import { describe, expect, it, vi } from 'vitest';
import { authenticatedUser, buildTestApplication, companyAId, mutationHeaders, signAccessToken, type TestApplication } from './tenant-isolation-fixtures.js';

const createdAt = new Date('2026-01-01T00:00:00.000Z');
const futureDate = new Date('2999-01-01T00:00:00.000Z');
const memberUser = { id: 'user-b', email: 'b@example.com', name: null, avatarUrl: null };
const administrator = { companyId: companyAId, userId: authenticatedUser.sub, role: 'ADMIN', createdAt };

const request = (application: TestApplication, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
  application.inject({ method, url, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) }, ...(payload ? { payload } : {}) });

// The first lookup is the authorization guard, the following ones belong to the route.
const buildTransactionPrisma = (transactionClient: object) => ({
  companyMembership: { findUnique: vi.fn(async () => administrator) },
  $transaction: vi.fn(async (callback: (client: object) => Promise<unknown>) => callback(transactionClient))
});

describe('PATCH /companies/:companyId/members/:userId', () => {
  it('updates the role of a member of the path company', async () => {
    const update = vi.fn(async () => ({ ...administrator, userId: 'user-b', role: 'ACCOUNTANT', user: memberUser }));
    const findUnique = vi.fn(async () => ({ ...administrator, userId: 'user-b', role: 'VIEWER' }));
    const application = await buildTestApplication(buildTransactionPrisma({ companyMembership: { findUnique, update } }));

    const response = await request(application, 'PATCH', `/companies/${companyAId}/members/user-b`, { role: 'ACCOUNTANT' });

    expect(response.json()).toEqual({ userId: 'user-b', role: 'ACCOUNTANT', createdAt: createdAt.toISOString(), user: memberUser });
    expect(findUnique).toHaveBeenCalledWith({ where: { companyId_userId: { companyId: companyAId, userId: 'user-b' } } });
    expect(update).toHaveBeenCalledWith({
      where: { companyId_userId: { companyId: companyAId, userId: 'user-b' } },
      data: { role: 'ACCOUNTANT' },
      include: { user: { select: { id: true, email: true, name: true, avatarUrl: true } } }
    });
    await application.close();
  });

  it('returns 404 for a user that is not a member', async () => {
    const application = await buildTestApplication(buildTransactionPrisma({ companyMembership: { findUnique: vi.fn(async () => null) } }));

    const response = await request(application, 'PATCH', `/companies/${companyAId}/members/user-b`, { role: 'VIEWER' });

    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'Member not found' });
    await application.close();
  });
});

describe('DELETE /companies/:companyId/members/:userId', () => {
  it('deletes the membership of the path company', async () => {
    const remove = vi.fn(async () => ({}));
    const findUnique = vi.fn(async () => ({ ...administrator, userId: 'user-b', role: 'ADMIN' }));
    const count = vi.fn(async () => 2);
    const application = await buildTestApplication(buildTransactionPrisma({ companyMembership: { findUnique, count, delete: remove } }));

    const response = await request(application, 'DELETE', `/companies/${companyAId}/members/user-b`);

    expect(response.statusCode).toBe(204);
    expect(count).toHaveBeenCalledWith({ where: { companyId: companyAId, role: 'ADMIN' } });
    expect(remove).toHaveBeenCalledWith({ where: { companyId_userId: { companyId: companyAId, userId: 'user-b' } } });
    await application.close();
  });
});

describe('POST /companies/:companyId/invites', () => {
  it('returns 409 for an email that already belongs to a member', async () => {
    const userFindUnique = vi.fn(async () => memberUser);
    const create = vi.fn();
    const findUnique = vi.fn(async () => administrator);
    const application = await buildTestApplication({ companyMembership: { findUnique }, user: { findUnique: userFindUnique }, userInvite: { create } });

    const response = await request(application, 'POST', `/companies/${companyAId}/invites`, { email: memberUser.email });

    expect(response.json()).toEqual({ statusCode: 409, error: 'Conflict', message: 'User is already a member of this company' });
    expect(userFindUnique).toHaveBeenCalledWith({ where: { email: memberUser.email } });
    expect(findUnique).toHaveBeenLastCalledWith({ where: { companyId_userId: { companyId: companyAId, userId: 'user-b' } } });
    expect(create).not.toHaveBeenCalled();
    await application.close();
  });
});

describe('GET /companies/:companyId/invites', () => {
  it('lists pending invites of the path company', async () => {
    const findMany = vi.fn(async () => [{ id: 'invite-1', email: 'c@example.com', role: 'VIEWER', token: 'secret', expiresAt: futureDate, createdAt }]);
    const application = await buildTestApplication({ companyMembership: { findUnique: vi.fn(async () => administrator) }, userInvite: { findMany } });

    const response = await request(application, 'GET', `/companies/${companyAId}/invites`);

    expect(response.json()).toEqual([
      { id: 'invite-1', email: 'c@example.com', role: 'VIEWER', expiresAt: futureDate.toISOString(), createdAt: createdAt.toISOString() }
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { companyId: companyAId, acceptedAt: null, expiresAt: { gt: expect.any(Date) } },
      orderBy: { createdAt: 'desc' }
    });
    await application.close();
  });
});

describe('POST /invites/:token/accept', () => {
  const pendingInvite = { companyId: companyAId, email: authenticatedUser.email, role: 'VIEWER', acceptedAt: null, expiresAt: futureDate };

  it.each([
    ['an unknown token', null, null, null, 404, 'Invite not found or already used'],
    ['an accepted invite', { ...pendingInvite, acceptedAt: createdAt }, null, null, 409, 'Invite already accepted'],
    ['an expired invite', { ...pendingInvite, expiresAt: createdAt }, null, null, 410, 'Invite has expired'],
    ['a missing user', pendingInvite, null, null, 401, 'User not found'],
    ['another email', pendingInvite, { email: 'other@example.com' }, null, 403, 'This invite was sent to a different email address'],
    ['an existing member', pendingInvite, { email: authenticatedUser.email }, administrator, 409, 'Already a member of this company']
  ])('rejects %s and claims nothing', async (_name, invite, user, membership, statusCode, message) => {
    const transaction = vi.fn();
    const application = await buildTestApplication({
      userInvite: { findUnique: vi.fn(async () => invite) },
      user: { findUnique: vi.fn(async () => user) },
      companyMembership: { findUnique: vi.fn(async () => membership) },
      $transaction: transaction
    });

    const response = await request(application, 'POST', '/invites/token-1/accept');

    expect(response.statusCode).toBe(statusCode);
    expect(response.json().message).toBe(message);
    expect(transaction).not.toHaveBeenCalled();
    await application.close();
  });

  it('claims the invite and creates the membership for the authenticated user', async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const create = vi.fn(async () => ({}));
    const userFindUnique = vi.fn(async () => ({ email: authenticatedUser.email }));
    const inviteFindUnique = vi.fn(async () => pendingInvite);
    const application = await buildTestApplication({
      userInvite: { findUnique: inviteFindUnique },
      user: { findUnique: userFindUnique },
      companyMembership: { findUnique: vi.fn(async () => null) },
      $transaction: vi.fn(async (callback: (client: object) => Promise<unknown>) =>
        callback({ userInvite: { updateMany }, companyMembership: { create } }))
    });

    const response = await request(application, 'POST', '/invites/token-1/accept');

    expect(response.json()).toEqual({ companyId: companyAId, role: 'VIEWER' });
    expect(inviteFindUnique).toHaveBeenCalledWith({ where: { token: 'token-1' } });
    expect(userFindUnique).toHaveBeenCalledWith({ where: { id: authenticatedUser.sub } });
    expect(updateMany).toHaveBeenCalledWith({ where: { token: 'token-1', acceptedAt: null }, data: { acceptedAt: expect.any(Date) } });
    expect(create).toHaveBeenCalledWith({ data: { companyId: companyAId, userId: authenticatedUser.sub, role: 'VIEWER' } });
    await application.close();
  });
});
