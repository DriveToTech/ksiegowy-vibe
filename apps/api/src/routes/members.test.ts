import { Prisma, type CompanyMembership, type PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import type { BuildAppOptions } from '../app.js';
import type { AccessTokenPayload, AuthConfig } from '../lib/auth-config.js';

const householdDatabase = {
  $disconnect: vi.fn(async () => undefined)
} as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>;

const authConfig: AuthConfig = {
  nodeEnv: 'test',
  jwt: { accessSecret: 'test-access-secret', refreshSecret: 'test-refresh-secret', accessTtl: '15m', refreshTtl: '30d' },
  cookies: {
    accessTokenName: 'auth_token',
    refreshTokenName: 'refresh_token',
    accessMaxAgeSeconds: 900,
    refreshMaxAgeSeconds: 2592000,
    secure: false,
    sameSite: 'lax',
    path: '/'
  },
  google: { enabled: false, missingEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'], providedEnv: [] }
};

const buildMembership = (role: CompanyMembership['role'], userId = 'admin-1') =>
  Builder<CompanyMembership>().companyId('company-1').userId(userId).role(role).createdAt(new Date('2026-01-01T00:00:00.000Z')).build();

const signAccessToken = (app: Awaited<ReturnType<typeof buildApp>>, payload: AccessTokenPayload): string =>
  (app.jwt as unknown as { access: { sign: (value: AccessTokenPayload) => string } }).access.sign(payload);

const tokenPayload: AccessTokenPayload = { sub: 'admin-1', email: 'admin@example.com', name: 'Admin' };

describe('requireCompanyRole()', () => {
  it('denies the next request with a still-valid token once the membership is revoked', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(buildMembership('ADMIN')).mockResolvedValueOnce(null);
    const findMany = vi.fn(async () => []);
    const prisma = { companyMembership: { findUnique, findMany } } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    const cookies = { auth_token: signAccessToken(app, tokenPayload) };

    const firstResponse = await app.inject({ method: 'GET', url: '/companies/company-1/members', cookies });
    const secondResponse = await app.inject({ method: 'GET', url: '/companies/company-1/members', cookies });

    expect(firstResponse.statusCode).toBe(200);
    expect(secondResponse.statusCode).toBe(404);
    expect(findUnique).toHaveBeenCalledWith({ where: { companyId_userId: { companyId: 'company-1', userId: 'admin-1' } } });
    await app.close();
  });

  it('removes mutation access when an admin is demoted to VIEWER while the token is still valid', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(buildMembership('ADMIN')).mockResolvedValueOnce(buildMembership('VIEWER'));
    const prisma = {
      companyMembership: { findUnique },
      userInvite: { findMany: vi.fn(async () => []) }
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    const cookies = { auth_token: signAccessToken(app, tokenPayload) };

    const asAdmin = await app.inject({ method: 'GET', url: '/companies/company-1/invites', cookies });
    const asViewer = await app.inject({ method: 'GET', url: '/companies/company-1/invites', cookies });

    expect(asAdmin.statusCode).toBe(200);
    expect(asViewer.statusCode).toBe(403);
    await app.close();
  });

  it('returns 404 for another tenant and 403 for a VIEWER mutation', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(buildMembership('VIEWER'));
    const prisma = { companyMembership: { findUnique } } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    const cookies = { auth_token: signAccessToken(app, tokenPayload) };

    const otherTenant = await app.inject({ method: 'GET', url: '/companies/other-company/members', cookies });
    const viewerMutation = await app.inject({
      method: 'PATCH',
      url: '/companies/company-1',
      headers: { origin: 'http://localhost:3000' },
      cookies,
      payload: { name: 'Renamed' }
    });

    expect(otherTenant.statusCode).toBe(404);
    expect(viewerMutation.statusCode).toBe(403);
    await app.close();
  });
});

describe('PATCH /companies/:companyId/members/:userId', () => {
  const buildMemberApp = async (transaction: unknown, outerMembership = buildMembership('ADMIN')) => {
    const prisma = {
      companyMembership: { findUnique: vi.fn(async () => outerMembership) },
      $transaction: transaction
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    return { app, cookies: { auth_token: signAccessToken(app, tokenPayload) } };
  };

  const patchRole = (app: Awaited<ReturnType<typeof buildApp>>, cookies: Record<string, string>, userId: string, role: string) =>
    app.inject({
      method: 'PATCH',
      url: `/companies/company-1/members/${userId}`,
      headers: { origin: 'http://localhost:3000' },
      cookies,
      payload: { role }
    });

  it('rejects demoting the last ADMIN inside a Serializable transaction', async () => {
    const transactionClient = {
      companyMembership: {
        findUnique: vi.fn(async () => buildMembership('ADMIN', 'admin-2')),
        count: vi.fn(async () => 1),
        update: vi.fn()
      }
    };
    const transaction = vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback(transactionClient));
    const { app, cookies } = await buildMemberApp(transaction);

    const response = await patchRole(app, cookies, 'admin-2', 'VIEWER');

    expect(response.statusCode).toBe(409);
    expect(transactionClient.companyMembership.update).not.toHaveBeenCalled();
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    await app.close();
  });

  it('keeps at least one admin when two admins demote each other concurrently', async () => {
    const administrators = new Set(['admin-1', 'admin-2']);
    // Models Serializable behavior: the first transaction commits, the conflicting second one aborts with P2034.
    const transaction = vi.fn(async (callback: (client: unknown) => Promise<unknown>) => {
      if (administrators.size < 2) {
        throw new Prisma.PrismaClientKnownRequestError('Serialization failure', { code: 'P2034', clientVersion: 'test' });
      }
      const transactionClient = {
        companyMembership: {
          findUnique: vi.fn(async () => buildMembership('ADMIN', 'admin-2')),
          count: vi.fn(async () => administrators.size),
          update: vi.fn(async () => {
            administrators.delete('admin-2');
            return { ...buildMembership('VIEWER', 'admin-2'), user: { id: 'admin-2', email: 'two@example.com', name: null, avatarUrl: null } };
          })
        }
      };
      return callback(transactionClient);
    });
    const { app, cookies } = await buildMemberApp(transaction);

    const firstResponse = await patchRole(app, cookies, 'admin-2', 'VIEWER');
    const secondResponse = await patchRole(app, cookies, 'admin-2', 'VIEWER');

    expect(firstResponse.statusCode).toBe(200);
    expect(secondResponse.statusCode).toBe(409);
    expect(administrators.size).toBe(1);
    // A real-database concurrency test is deferred to issues #30/#31 (Postgres test harness).
    await app.close();
  });
});

describe('DELETE /companies/:companyId/members/:userId', () => {
  it('rejects removing the last ADMIN', async () => {
    const transactionClient = {
      companyMembership: {
        findUnique: vi.fn(async () => buildMembership('ADMIN', 'admin-2')),
        count: vi.fn(async () => 1),
        delete: vi.fn()
      }
    };
    const prisma = {
      companyMembership: { findUnique: vi.fn(async () => buildMembership('ADMIN')) },
      $transaction: vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback(transactionClient))
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });

    const response = await app.inject({
      method: 'DELETE',
      url: '/companies/company-1/members/admin-2',
      headers: { origin: 'http://localhost:3000' },
      cookies: { auth_token: signAccessToken(app, tokenPayload) }
    });

    expect(response.statusCode).toBe(409);
    expect(transactionClient.companyMembership.delete).not.toHaveBeenCalled();
    await app.close();
  });
});
