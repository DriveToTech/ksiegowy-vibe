import { afterEach, describe, expect, it, vi } from 'vitest';
import { Builder } from 'builder-pattern';
import type { AuthMeResponse, AuthUser } from '@ksiegowy/types/auth';
import { ApiClientError } from './api-client';
import { getAuthSession, getOptionalAuthSession, requireAuthSession } from './auth';

const { redirect, cookieValues } = vi.hoisted(() => ({
  redirect: vi.fn((destination: string): never => {
    throw new Error(`redirect:${destination}`);
  }),
  cookieValues: new Map<string, string>()
}));

vi.mock('next/navigation', () => ({ redirect }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieValues.has(name) ? { name, value: cookieValues.get(name) } : undefined),
    has: (name: string) => cookieValues.has(name)
  })
}));

const user = Builder<AuthUser>().id('user-1').email('owner@example.com').name('Owner').avatarUrl(null).build();
const households: AuthMeResponse['households'] = [{ id: 'household-1', role: 'OWNER', name: 'Home' }];

function authMeResponse() {
  return Builder<AuthMeResponse>().authenticated(true).user(user).companies([]).households(households);
}

const payloadWithoutHouseholds = () => Builder<Partial<AuthMeResponse>>().authenticated(true).user(user).companies([]).build();

const violation = new ApiClientError(
  'Response of /auth/me violates its contract: households: Invalid input: expected array, received undefined',
  200,
  'RESPONSE_CONTRACT_VIOLATION'
);

function signIn(response: () => Response, companies: unknown = []) {
  cookieValues.set('auth_token', 'token').set('refresh_token', 'token');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/auth/me') ? response() : Response.json(companies))));
}

afterEach(() => {
  cookieValues.clear();
  redirect.mockClear();
  vi.unstubAllGlobals();
});

describe('getAuthSession()', () => {
  it('returns the session of a payload that matches the /auth/me contract', async () => {
    signIn(() => Response.json(authMeResponse().build()));

    await expect(getAuthSession()).resolves.toEqual({
      authenticated: true,
      user,
      companies: [],
      companyRoles: {},
      activeCompanyId: null,
      activeKsefEnvironment: null,
      households,
      activeHouseholdId: 'household-1',
      activeMode: 'business'
    });
  });
});

describe('requireAuthSession()', () => {
  it('throws a contract violation when the companies response drifts', async () => {
    signIn(() => Response.json(authMeResponse().build()), [{ id: 'company-1' }]);

    await expect(requireAuthSession('/dashboard')).rejects.toMatchObject({ code: 'RESPONSE_CONTRACT_VIOLATION' });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('throws the contract violation without redirecting', async () => {
    signIn(() => Response.json(payloadWithoutHouseholds()));

    await expect(requireAuthSession('/dashboard')).rejects.toEqual(violation);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('redirects a 401 with a refresh cookie to the session refresh', async () => {
    signIn(() => new Response(null, { status: 401 }));

    await expect(requireAuthSession('/dashboard')).rejects.toThrow('redirect:/api/session/refresh?next=%2Fdashboard');
  });
});

describe('getOptionalAuthSession()', () => {
  it('returns an anonymous session on a 401', async () => {
    signIn(() => new Response(null, { status: 401 }));

    await expect(getOptionalAuthSession()).resolves.toMatchObject({ authenticated: false, user: null });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('throws a contract violation on a 200 body that is not JSON', async () => {
    signIn(() => new Response('<html></html>'));

    await expect(getOptionalAuthSession()).rejects.toMatchObject({
      message: 'Response of /auth/me violates its contract: (root): Invalid input: expected object, received null',
      code: 'RESPONSE_CONTRACT_VIOLATION',
      digest: 'RESPONSE_CONTRACT_VIOLATION'
    });
  });

  it('returns null on a server error', async () => {
    signIn(() => new Response(null, { status: 500 }));

    await expect(getOptionalAuthSession()).resolves.toBeNull();
  });

  it('returns null on a network error', async () => {
    signIn(() => {
      throw new TypeError('fetch failed');
    });

    await expect(getOptionalAuthSession()).resolves.toBeNull();
  });

  it('throws the contract violation instead of reading it as signed out', async () => {
    signIn(() => Response.json(payloadWithoutHouseholds()));

    await expect(getOptionalAuthSession()).rejects.toEqual(violation);
  });
});
