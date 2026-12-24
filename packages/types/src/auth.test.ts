import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { authMeResponseSchema, type AuthMeResponse } from './auth.js';

function authMeResponse(): AuthMeResponse {
  return Builder<AuthMeResponse>()
    .authenticated(true)
    .user({ id: 'user-1', email: 'owner@example.com', name: 'Owner', avatarUrl: 'https://example.com/avatar.png' })
    .companies([{ id: 'company-1', role: 'ADMIN' }])
    .households([{ id: 'household-1', role: 'OWNER', name: 'Home' }])
    .build();
}

describe('authMeResponseSchema.safeParse()', () => {
  it('accepts the payload returned by GET /auth/me', () => {
    const payload = authMeResponse();

    expect(authMeResponseSchema.safeParse(payload)).toEqual({ success: true, data: payload });
  });

  it('accepts null user name and avatar but rejects them when missing', () => {
    const payload = { ...authMeResponse(), user: { id: 'user-1', email: 'owner@example.com', name: null, avatarUrl: null } };
    const withoutOptionalFields = { ...authMeResponse(), user: { id: 'user-1', email: 'owner@example.com' } };

    expect(authMeResponseSchema.safeParse(payload)).toEqual({ success: true, data: payload });
    expect(authMeResponseSchema.safeParse(withoutOptionalFields).error?.issues).toEqual([
      { code: 'invalid_type', expected: 'string', path: ['user', 'name'], message: 'Invalid input: expected string, received undefined' },
      { code: 'invalid_type', expected: 'string', path: ['user', 'avatarUrl'], message: 'Invalid input: expected string, received undefined' },
    ]);
  });

  it('rejects a payload without a required field', () => {
    const { user: _user, ...payload } = authMeResponse();

    expect(authMeResponseSchema.safeParse(payload).error?.issues).toEqual([
      { code: 'invalid_type', expected: 'object', path: ['user'], message: 'Invalid input: expected object, received undefined' },
    ]);
  });

  it('rejects company and household roles outside the contract', () => {
    const payload = {
      ...authMeResponse(),
      companies: [{ id: 'company-1', role: 'OWNER' }],
      households: [{ id: 'household-1', role: 'ADMIN', name: 'Home' }],
    };

    expect(authMeResponseSchema.safeParse(payload).error?.issues).toEqual([
      { code: 'invalid_value', values: ['ADMIN', 'ACCOUNTANT', 'VIEWER'], path: ['companies', 0, 'role'], message: 'Invalid option: expected one of "ADMIN"|"ACCOUNTANT"|"VIEWER"' },
      { code: 'invalid_value', values: ['OWNER', 'MEMBER'], path: ['households', 0, 'role'], message: 'Invalid option: expected one of "OWNER"|"MEMBER"' },
    ]);
  });

  it('strips fields the contract does not know so additive API changes stay compatible', () => {
    const payload = { ...authMeResponse(), featureFlags: ['beta'] };

    expect(authMeResponseSchema.safeParse(payload)).toEqual({ success: true, data: authMeResponse() });
  });
});
