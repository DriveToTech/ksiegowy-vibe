import type { PrismaClient } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import type { AuthConfig } from '../lib/auth-config.js';
import type { BuildAppOptions } from '../app.js';

const authConfig: AuthConfig = {
  nodeEnv: 'test',
  jwt: {
    accessSecret: 'test-access-secret',
    refreshSecret: 'test-refresh-secret',
    accessTtl: '15m',
    refreshTtl: '30d'
  },
  cookies: {
    accessTokenName: 'auth_token' as const,
    refreshTokenName: 'refresh_token' as const,
    accessMaxAgeSeconds: 900,
    refreshMaxAgeSeconds: 2592000,
    secure: false,
    sameSite: 'lax' as const,
    path: '/' as const
  },
  google: {
    enabled: false,
    missingEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'],
    providedEnv: []
  }
};

describe('ready route', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns ok when both database queries succeed', async () => {
    const queryRaw = vi.fn(async () => [{ ready: 1 }]);
    const disconnect = vi.fn(async () => undefined);
    const prisma = {
      $queryRaw: queryRaw,
      $disconnect: disconnect
    } as unknown as PrismaClient;

    const householdQueryRaw = vi.fn(async () => [{ ready: 1 }]);
    const app = await buildApp({
      logger: false,
      prismaClient: prisma,
      householdDatabaseClient: {
        $queryRaw: householdQueryRaw
      } as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>,
      authConfig
    });

    const response = await app.inject({
      method: 'GET',
      url: '/ready'
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'ok',
      database: 'ok'
    });
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(householdQueryRaw).toHaveBeenCalledTimes(1);

    await app.close();

    expect(disconnect).not.toHaveBeenCalled();
  });

  it('returns 503 when a database query fails', async () => {
    const app = await buildApp({
      logger: false,
      prismaClient: { $queryRaw: vi.fn(async () => [{ ready: 1 }]) } as unknown as PrismaClient,
      householdDatabaseClient: {
        $queryRaw: vi.fn(async () => { throw new Error('connection refused'); })
      } as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>,
      authConfig
    });

    const response = await app.inject({ method: 'GET', url: '/ready' });

    expect(response.statusCode).toBe(503);
    expect(response.json().message).toBe('Database unavailable');
    await app.close();
  });
});
