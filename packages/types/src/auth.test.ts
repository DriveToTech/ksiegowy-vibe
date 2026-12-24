import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { authMeResponseSchema, type AuthMeResponse } from './auth.js';

function authMeResponse(): AuthMeResponse {
  return Builder<AuthMeResponse>()
    .authenticated(true)
    .user({ id: 'user-1', email: 'owner@example.com', name: 'Owner', avatarUrl: null })
    .companies([{ id: 'company-1', role: 'ADMIN' }])
    .households([{ id: 'household-1', role: 'OWNER', name: 'Home' }])
    .build();
}

describe('authMeResponseSchema.parse()', () => {
  it('accepts the payload returned by GET /auth/me', () => {
    const payload = authMeResponse();

    expect(authMeResponseSchema.parse(payload)).toEqual(payload);
  });

  it('rejects a payload without a required field', () => {
    const { user: _user, ...payload } = authMeResponse();

    expect(() => authMeResponseSchema.parse(payload)).toThrow(/user/);
  });

  it('strips fields the contract does not know so additive API changes stay compatible', () => {
    const payload = { ...authMeResponse(), featureFlags: ['beta'] };

    expect(authMeResponseSchema.parse(payload)).toEqual(authMeResponse());
  });
});
