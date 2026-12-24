import { afterEach, describe, expect, it, vi } from 'vitest';
import { Builder } from 'builder-pattern';
import type { AuthMeResponse } from '@ksiegowy/types/auth';
import { ApiClientError } from './api-client';
import { getCurrentUser } from './api';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));

function authMeResponse(): AuthMeResponse {
  return Builder<AuthMeResponse>()
    .authenticated(true)
    .user({ id: 'user-1', email: 'owner@example.com', name: 'Owner', avatarUrl: null })
    .companies([])
    .households([])
    .build();
}

describe('getCurrentUser()', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns the user of a payload that matches the /auth/me contract', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(authMeResponse()))));

    await expect(getCurrentUser()).resolves.toEqual({ id: 'user-1', email: 'owner@example.com', name: 'Owner', avatarUrl: null });
  });

  it('throws a contract violation when the API renames a required field', async () => {
    const { user, ...payload } = authMeResponse();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...payload, account: user }))));

    await expect(getCurrentUser()).rejects.toEqual(new ApiClientError(
      'Response of /auth/me violates its contract: user: Invalid input: expected object, received undefined',
      200,
      'RESPONSE_CONTRACT_VIOLATION',
    ));
  });
});
