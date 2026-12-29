import { afterEach, describe, expect, it, vi } from 'vitest';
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

const user = { id: 'user-1', email: 'owner@example.com', name: 'Owner', avatarUrl: null };
const households = [{ id: 'household-1', role: 'OWNER', name: 'Home' }];
const validPayload = { authenticated: true, user, companies: [], households };
const violation = new ApiClientError(
  'Response of /auth/me violates its contract: households: Invalid input: expected array, received undefined',
  200,
  'RESPONSE_CONTRACT_VIOLATION'
);

function signIn(response: () => Response) {
  cookieValues.set('auth_token', 'token').set('refresh_token', 'token');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/auth/me') ? response() : Response.json([]))));
}

afterEach(() => {
  cookieValues.clear();
  redirect.mockClear();
  vi.unstubAllGlobals();
});

describe('getAuthSession()', () => {
  it('returns the session of a payload that matches the /auth/me contract', async () => {
    signIn(() => Response.json(validPayload));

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
  it('throws the contract violation without redirecting', async () => {
    signIn(() => Response.json({ authenticated: true, user, companies: [] }));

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
    signIn(() => Response.json({ authenticated: true, user, companies: [] }));

    await expect(getOptionalAuthSession()).rejects.toEqual(violation);
  });
});
