import { describe, expect, it, vi } from 'vitest';
import { authConfig, buildTestApplication } from '../tenant-isolation-fixtures.js';

const membershipSelect = { memberships: { select: { companyId: true, role: true } } };
const storedUser = { id: 'user-1', email: 'jane@example.com', name: 'Jane', avatarUrl: null, memberships: [] };
const googleProfile = { sub: 'google-1', email: 'jane@example.com', email_verified: true, name: 'Jane' };

// The OAuth plugin performs network discovery when enabled, so it is stubbed after the application is built.
const buildSignInApplication = async (prisma: unknown, profile: unknown) => {
  const application = await buildTestApplication(prisma);
  Object.defineProperty(application, 'authConfig', { value: { ...authConfig, google: { enabled: true, missingEnv: [], providedEnv: [] } } });
  application.decorate('oauth2GoogleOAuth2', {
    getAccessTokenFromAuthorizationCodeFlow: vi.fn(async () => ({ token: { access_token: 'token' } })),
    userinfo: vi.fn(async () => profile)
  } as never);
  return application;
};

const callbackRequest = { method: 'GET', url: '/auth/google/callback?code=code-1&state=state-1' } as const;

describe('GET /auth/google/callback', () => {
  it('creates a user that matches neither the Google id nor the email', async () => {
    const findUnique = vi.fn(async () => null);
    const create = vi.fn(async () => storedUser);
    const findMany = vi.fn(async () => [{ companyId: 'company-1', role: 'ADMIN' }]);
    const application = await buildSignInApplication({ user: { findUnique, create }, companyMembership: { findMany } }, googleProfile);

    const response = await application.inject(callbackRequest);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'authenticated',
      user: { id: 'user-1', email: 'jane@example.com', name: 'Jane', avatarUrl: null },
      companies: [{ id: 'company-1', role: 'ADMIN' }],
      redirectTo: null
    });
    expect(findUnique.mock.calls).toEqual([
      [{ where: { googleId: 'google-1' }, include: membershipSelect }],
      [{ where: { email: 'jane@example.com' }, include: membershipSelect }]
    ]);
    expect(create).toHaveBeenCalledWith({
      data: { email: 'jane@example.com', googleId: 'google-1', name: 'Jane', lastLoginAt: expect.any(Date) }
    });
    expect(findMany).toHaveBeenCalledWith({ where: { userId: 'user-1' }, select: { companyId: true, role: true } });
    expect(response.cookies.map((cookie) => cookie.name)).toEqual(['auth_token', 'refresh_token']);
    await application.close();
  });

  it('updates the user found by email', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(storedUser);
    const update = vi.fn(async () => storedUser);
    const application = await buildSignInApplication(
      { user: { findUnique, update }, companyMembership: { findMany: vi.fn(async () => []) } },
      googleProfile
    );

    const response = await application.inject(callbackRequest);

    expect(response.statusCode).toBe(200);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { email: 'jane@example.com', googleId: 'google-1', name: 'Jane', lastLoginAt: expect.any(Date) }
    });
    await application.close();
  });

  it('returns 409 and writes nothing when the Google id and the email belong to different users', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(storedUser).mockResolvedValueOnce({ ...storedUser, id: 'user-2' });
    const update = vi.fn();
    const create = vi.fn();
    const application = await buildSignInApplication({ user: { findUnique, update, create } }, googleProfile);

    const response = await application.inject(callbackRequest);

    expect(response.json()).toEqual({ statusCode: 409, error: 'Conflict', message: 'Google account conflicts with an existing user record' });
    expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 403 for an unverified email and 502 for an invalid profile without reading users', async () => {
    const findUnique = vi.fn();
    const unverified = await buildSignInApplication({ user: { findUnique } }, { ...googleProfile, email_verified: false });
    const invalid = await buildSignInApplication({ user: { findUnique } }, { sub: 'google-1' });

    const unverifiedResponse = await unverified.inject(callbackRequest);
    const invalidResponse = await invalid.inject(callbackRequest);

    expect(unverifiedResponse.statusCode).toBe(403);
    expect(invalidResponse.statusCode).toBe(502);
    expect(findUnique).not.toHaveBeenCalled();
    await unverified.close();
    await invalid.close();
  });
});

describe('POST /auth/refresh', () => {
  it('returns 401 when the user of the refresh token no longer exists', async () => {
    const findUnique = vi.fn(async () => null);
    const application = await buildTestApplication({ user: { findUnique } });
    const refreshToken = (application.jwt as unknown as { refresh: { sign: (payload: object) => string } }).refresh.sign({
      sub: 'user-1',
      email: 'jane@example.com',
      tokenType: 'refresh'
    });

    const response = await application.inject({
      method: 'POST',
      url: '/auth/refresh',
      headers: { origin: 'http://localhost:3000' },
      cookies: { refresh_token: refreshToken }
    });

    expect(response.json()).toEqual({ statusCode: 401, error: 'Unauthorized', message: 'User user-1 not found' });
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'user-1' }, include: membershipSelect });
    await application.close();
  });
});
