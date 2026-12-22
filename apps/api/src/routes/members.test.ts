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

  it('allows ACCOUNTANT where the minimum is ACCOUNTANT and returns 403 where it is ADMIN', async () => {
    const accountantMembership = buildMembership('ACCOUNTANT');
    const updatedCompany = {
      id: 'company-1', name: 'Renamed', nip: '1234563218', addressLine1: 'Main 1', addressLine2: null, email: null, phone: null,
      bankName: null, bankAccount: null, vatStatus: 'ACTIVE', ksefEnv: 'TEST', invoiceNumberPattern: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'), updatedAt: new Date('2026-01-01T00:00:00.000Z')
    };
    const prisma = {
      companyMembership: { findUnique: vi.fn(async () => accountantMembership) },
      company: { update: vi.fn(async () => updatedCompany) }
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    const cookies = { auth_token: signAccessToken(app, tokenPayload) };

    const allowed = await app.inject({
      method: 'PATCH', url: '/companies/company-1', headers: { origin: 'http://localhost:3000' }, cookies, payload: { name: 'Renamed' }
    });
    const deniedAdminRoute = await app.inject({ method: 'GET', url: '/companies/company-1/invites', cookies });

    expect(allowed.statusCode).toBe(200);
    expect(deniedAdminRoute.statusCode).toBe(403);
    await app.close();
  });

  it('returns 400 when the configured route parameter is missing', async () => {
    const prisma = { companyMembership: { findUnique: vi.fn() } } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    app.get('/probe/:otherParameter', { preHandler: [app.requireCompanyRole('VIEWER')] }, async () => ({ ok: true }));
    const cookies = { auth_token: signAccessToken(app, tokenPayload) };

    const response = await app.inject({ method: 'GET', url: '/probe/value', cookies });

    expect(response.statusCode).toBe(400);
    expect(prisma.companyMembership.findUnique).not.toHaveBeenCalled();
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

describe('GET /files/:fileId', () => {
  it('returns 404 File not found for a non-member of the owning company', async () => {
    const prisma = {
      fileRecord: { findUnique: vi.fn(async () => ({ id: 'file-1', companyId: 'company-2', invoice: null, incomingInvoice: null })) },
      companyMembership: { findUnique: vi.fn(async () => null) }
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });

    const response = await app.inject({ method: 'GET', url: '/files/file-1', cookies: { auth_token: signAccessToken(app, tokenPayload) } });

    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe('File not found');
    await app.close();
  });
});

describe('POST /invites/:token/accept', () => {
  const buildAcceptApp = async (claimedCount: number) => {
    const transactionClient = {
      userInvite: { updateMany: vi.fn(async () => ({ count: claimedCount })) },
      companyMembership: { create: vi.fn(async () => buildMembership('VIEWER', 'invitee-1')) }
    };
    const prisma = {
      userInvite: {
        findUnique: vi.fn(async () => ({
          companyId: 'company-1', email: 'invitee@example.com', role: 'VIEWER', acceptedAt: null, expiresAt: new Date(Date.now() + 60000)
        }))
      },
      user: { findUnique: vi.fn(async () => ({ id: 'invitee-1', email: 'invitee@example.com' })) },
      companyMembership: { findUnique: vi.fn(async () => null) },
      $transaction: vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback(transactionClient))
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    const cookies = { auth_token: signAccessToken(app, { sub: 'invitee-1', email: 'invitee@example.com' }) };
    return { app, cookies, transactionClient };
  };

  it('rejects a second accept of the same invite when the claim updates nothing', async () => {
    const { app, cookies, transactionClient } = await buildAcceptApp(0);

    const response = await app.inject({ method: 'POST', url: '/invites/token-1/accept', headers: { origin: 'http://localhost:3000' }, cookies });

    expect(response.statusCode).toBe(409);
    expect(transactionClient.companyMembership.create).not.toHaveBeenCalled();
    await app.close();
  });

  it('accepts the invite once and maps a duplicate membership to 409', async () => {
    const { app, cookies, transactionClient } = await buildAcceptApp(1);
    const headers = { origin: 'http://localhost:3000' };

    const accepted = await app.inject({ method: 'POST', url: '/invites/token-1/accept', headers, cookies });
    transactionClient.companyMembership.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint', { code: 'P2002', clientVersion: 'test' })
    );
    const duplicate = await app.inject({ method: 'POST', url: '/invites/token-1/accept', headers, cookies });

    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toEqual({ companyId: 'company-1', role: 'VIEWER' });
    expect(duplicate.statusCode).toBe(409);
    await app.close();
  });
});

describe('GET /companies/:companyId/members', () => {
  it('returns 401 without a token and does not read memberships', async () => {
    const findUnique = vi.fn();
    const prisma = { companyMembership: { findUnique } } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });

    const response = await app.inject({ method: 'GET', url: '/companies/company-1/members' });

    expect(response.statusCode).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
    await app.close();
  });

  it('lists members of the company for a VIEWER with the full payload', async () => {
    const findMany = vi.fn(async () => [
      {
        ...buildMembership('ADMIN', 'admin-2'),
        user: { id: 'admin-2', email: 'two@example.com', name: 'Two', avatarUrl: null }
      }
    ]);
    const prisma = { companyMembership: { findUnique: vi.fn(async () => buildMembership('VIEWER')), findMany } } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });

    const response = await app.inject({ method: 'GET', url: '/companies/company-1/members', cookies: { auth_token: signAccessToken(app, tokenPayload) } });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        userId: 'admin-2',
        role: 'ADMIN',
        createdAt: '2026-01-01T00:00:00.000Z',
        user: { id: 'admin-2', email: 'two@example.com', name: 'Two', avatarUrl: null }
      }
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { companyId: 'company-1' },
      include: { user: { select: { id: true, email: true, name: true, avatarUrl: true } } },
      orderBy: { createdAt: 'asc' }
    });
    await app.close();
  });
});

describe('member mutations by roles below ADMIN', () => {
  const buildAccountantApp = async () => {
    const transaction = vi.fn();
    const create = vi.fn();
    const prisma = {
      companyMembership: { findUnique: vi.fn(async () => buildMembership('ACCOUNTANT')) },
      userInvite: { create },
      $transaction: transaction
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    return { app, transaction, create, cookies: { auth_token: signAccessToken(app, tokenPayload) } };
  };
  const headers = { origin: 'http://localhost:3000' };

  it('returns 403 and changes nothing for PATCH, DELETE and invite creation', async () => {
    const { app, transaction, create, cookies } = await buildAccountantApp();

    const patched = await app.inject({ method: 'PATCH', url: '/companies/company-1/members/admin-2', headers, cookies, payload: { role: 'ADMIN' } });
    const deleted = await app.inject({ method: 'DELETE', url: '/companies/company-1/members/admin-2', headers, cookies });
    const invited = await app.inject({ method: 'POST', url: '/companies/company-1/invites', headers, cookies, payload: { email: 'new@example.com' } });

    expect([patched.statusCode, deleted.statusCode, invited.statusCode]).toEqual([403, 403, 403]);
    expect(transaction).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    await app.close();
  });
});

describe('POST /companies/:companyId/invites', () => {
  it('creates an invite bound to the path company and returns it', async () => {
    const create = vi.fn(async () => ({
      id: 'invite-1', email: 'new@example.com', role: 'VIEWER', token: 'generated-token', expiresAt: new Date('2026-01-08T00:00:00.000Z')
    }));
    const prisma = {
      companyMembership: { findUnique: vi.fn(async () => buildMembership('ADMIN')) },
      user: { findUnique: vi.fn(async () => null) },
      userInvite: { create }
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });

    const response = await app.inject({
      method: 'POST',
      url: '/companies/company-1/invites',
      headers: { origin: 'http://localhost:3000' },
      cookies: { auth_token: signAccessToken(app, tokenPayload) },
      payload: { email: 'new@example.com' }
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      id: 'invite-1', email: 'new@example.com', role: 'VIEWER', token: 'generated-token', expiresAt: '2026-01-08T00:00:00.000Z'
    });
    expect(create).toHaveBeenCalledWith({
      data: { companyId: 'company-1', email: 'new@example.com', role: 'VIEWER', token: expect.stringMatching(/^[0-9a-f]{64}$/), expiresAt: expect.any(Date) }
    });
    await app.close();
  });
});

describe('own membership protection', () => {
  it('rejects an admin changing their own role or removing themselves with 400', async () => {
    const transaction = vi.fn();
    const prisma = { companyMembership: { findUnique: vi.fn(async () => buildMembership('ADMIN')) }, $transaction: transaction } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    const headers = { origin: 'http://localhost:3000' };
    const cookies = { auth_token: signAccessToken(app, tokenPayload) };

    const patched = await app.inject({ method: 'PATCH', url: '/companies/company-1/members/admin-1', headers, cookies, payload: { role: 'VIEWER' } });
    const deleted = await app.inject({ method: 'DELETE', url: '/companies/company-1/members/admin-1', headers, cookies });

    expect(patched.statusCode).toBe(400);
    expect(deleted.statusCode).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
    await app.close();
  });
});
