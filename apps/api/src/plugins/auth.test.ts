import { describe, expect, it, vi } from 'vitest';
import { authenticatedUser, buildMembershipLookup, buildTestApplication, signAccessToken } from '../routes/tenant-isolation-fixtures.js';

describe('authenticate()', () => {
  const buildApplication = () => {
    const findUnique = buildMembershipLookup('ADMIN');
    const findMany = vi.fn(async () => []);
    return buildTestApplication({ companyMembership: { findUnique, findMany } }).then((application) => ({ application, findUnique }));
  };

  it('rejects a request without a token before any database access', async () => {
    const { application, findUnique } = await buildApplication();

    const response = await application.inject({ method: 'GET', url: '/companies/company-a/members' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ statusCode: 401, error: 'Unauthorized', message: 'Authentication required' });
    expect(findUnique).not.toHaveBeenCalled();
    await application.close();
  });

  it('rejects an expired token', async () => {
    const { application, findUnique } = await buildApplication();
    const expiredToken = signAccessToken(application, { expiresIn: '-10s' });

    const response = await application.inject({ method: 'GET', url: '/companies/company-a/members', cookies: { auth_token: expiredToken } });

    expect(response.statusCode).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
    await application.close();
  });

  it('rejects a token signed with a different secret (refresh secret used as access token)', async () => {
    const { application, findUnique } = await buildApplication();
    const tokenWithWrongSecret = (application.jwt as unknown as { refresh: { sign: (payload: object) => string } }).refresh.sign(authenticatedUser);

    const response = await application.inject({ method: 'GET', url: '/companies/company-a/members', cookies: { auth_token: tokenWithWrongSecret } });

    expect(response.statusCode).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
    await application.close();
  });

  it('accepts a valid token', async () => {
    const { application } = await buildApplication();

    const response = await application.inject({
      method: 'GET',
      url: '/companies/company-a/members',
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(200);
    await application.close();
  });
});
