import type { CompanyMembership, CompanyMembershipRole, PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { vi } from 'vitest';
import { buildApp } from '../app.js';
import type { BuildAppOptions } from '../app.js';
import type { AccessTokenPayload, AuthConfig } from '../lib/auth-config.js';

export const companyAId = 'company-a';
export const companyBId = 'company-b';
export const authenticatedUser: AccessTokenPayload = { sub: 'user-a', email: 'user-a@example.com', name: 'User A' };
export const mutationHeaders = { origin: 'http://localhost:3000', 'x-ksef-environment': 'TEST' };

export const authConfig: AuthConfig = {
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

export const householdDatabase = { $disconnect: vi.fn(async () => undefined) } as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>;

export type TestApplication = Awaited<ReturnType<typeof buildApp>>;

export const buildTestApplication = (prismaClient: unknown): Promise<TestApplication> =>
  buildApp({ logger: false, prismaClient: prismaClient as PrismaClient, householdDatabaseClient: householdDatabase, authConfig });

export const signAccessToken = (application: TestApplication, options?: { expiresIn: string }): string =>
  (application.jwt as unknown as { access: { sign: (payload: AccessTokenPayload, signOptions?: { expiresIn: string }) => string } }).access.sign(
    authenticatedUser,
    options
  );

export const buildMembershipLookup = (role: CompanyMembershipRole) =>
  vi.fn(async (query: { where: { companyId_userId: { companyId: string; userId: string } } }) =>
    query.where.companyId_userId.companyId === companyAId
      ? Builder<CompanyMembership>().companyId(companyAId).userId(authenticatedUser.sub).role(role).createdAt(new Date('2026-01-01T00:00:00.000Z')).build()
      : null
  );

export const householdAId = 'household-a';
export const householdBId = 'household-b';

/** The authenticated user is a member of household A only; household B lookups return no membership. */
export const buildHouseholdTestApplication = async () => {
  const householdMembershipLookup = vi.fn(async (query: { where: { householdId_userId: { householdId: string; userId: string } } }) =>
    query.where.householdId_userId.householdId === householdAId && query.where.householdId_userId.userId === authenticatedUser.sub
      ? { householdId: householdAId, userId: authenticatedUser.sub, userEmail: authenticatedUser.email, displayName: authenticatedUser.name }
      : null
  );
  const householdDatabaseClient = {
    householdMembership: { findUnique: householdMembershipLookup, updateMany: vi.fn() },
    $disconnect: vi.fn(async () => undefined)
  } as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>;
  const application = await buildApp({ logger: false, prismaClient: {} as unknown as PrismaClient, householdDatabaseClient, authConfig });
  return { application, householdMembershipLookup };
};
