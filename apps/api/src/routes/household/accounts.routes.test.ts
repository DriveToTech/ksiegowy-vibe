import { Prisma } from '@prisma/client';
import { HouseholdAccountServiceError, type HouseholdAccountWithBalance } from '@ksiegowy/household-service';
import type * as HouseholdService from '@ksiegowy/household-service';
import { Builder } from 'builder-pattern';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHouseholdTestApplication, householdAId, householdBId, mutationHeaders, signAccessToken, authenticatedUser } from '../tenant-isolation-fixtures.js';

const mockedOperations = vi.hoisted(() => ({
  listVisibleAccounts: vi.fn(),
  createAccount: vi.fn(),
  getVisibleAccount: vi.fn(),
  updateAccount: vi.fn()
}));

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mockedOperations
}));

const buildAccount = () =>
  Builder<HouseholdAccountWithBalance>()
    .id('account-1')
    .householdId(householdAId)
    .name('Savings')
    .type('SAVINGS')
    .accountNumberMask(null)
    .visibility('SHARED')
    .ownerUserId(null)
    .openingBalance(new Prisma.Decimal('10.00'))
    .creditLimit(null)
    .statementDay(null)
    .balance('25.00')
    .createdAt(new Date('2026-01-01T00:00:00.000Z'))
    .updatedAt(new Date('2026-01-02T00:00:00.000Z'))
    .build();

const serializedAccount = {
  id: 'account-1',
  householdId: householdAId,
  name: 'Savings',
  type: 'SAVINGS',
  accountNumberMask: null,
  visibility: 'SHARED',
  ownerUserId: null,
  openingBalance: '10',
  creditLimit: null,
  statementDay: null,
  balance: '25.00',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z'
};

const guardedRoutes = [
  { method: 'GET', path: 'accounts' },
  { method: 'POST', path: 'accounts', payload: { name: 'Savings', type: 'SAVINGS' } },
  { method: 'GET', path: 'accounts/account-1' },
  { method: 'PATCH', path: 'accounts/account-1', payload: { name: 'Renamed' } }
] as const;

describe('household accounts routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('every route()', () => {
    it.each(guardedRoutes)('rejects $method /households/:householdId/$path without a token and without database access', async ({ method, path, payload }) => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();

      const response = await application.inject({ method, url: `/households/${householdAId}/${path}`, headers: mutationHeaders, ...(payload ? { payload } : {}) });

      expect(response.statusCode).toBe(401);
      expect(householdMembershipLookup).not.toHaveBeenCalled();
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      await application.close();
    });

    it.each(guardedRoutes)('rejects $method /households/:householdId/$path for a non-member with 403 and no data access', async ({ method, path, payload }) => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();
      const accessToken = signAccessToken(application);

      const response = await application.inject({ method, url: `/households/${householdBId}/${path}`, headers: mutationHeaders, cookies: { auth_token: accessToken }, ...(payload ? { payload } : {}) });

      expect(response.statusCode).toBe(403);
      expect(response.json().message).toBe('Access denied');
      expect(householdMembershipLookup).toHaveBeenCalledWith({ where: { householdId_userId: { householdId: householdBId, userId: authenticatedUser.sub } } });
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      await application.close();
    });
  });

  describe('GET /households/:householdId/accounts', () => {
    it('lists accounts scoped by the household and the caller', async () => {
      mockedOperations.listVisibleAccounts.mockResolvedValue([buildAccount()]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/accounts`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([serializedAccount]);
      expect(mockedOperations.listVisibleAccounts).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub);
      await application.close();
    });
  });

  describe('POST /households/:householdId/accounts', () => {
    it('creates an account in the URL household and returns it with its balance', async () => {
      mockedOperations.createAccount.mockResolvedValue(buildAccount());
      mockedOperations.listVisibleAccounts.mockResolvedValue([buildAccount()]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'POST',
        url: `/households/${householdAId}/accounts`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { name: 'Savings', type: 'SAVINGS', openingBalance: '10.00' }
      });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual(serializedAccount);
      expect(mockedOperations.createAccount).toHaveBeenCalledWith(expect.anything(), {
        householdId: householdAId,
        userId: authenticatedUser.sub,
        name: 'Savings',
        type: 'SAVINGS',
        openingBalance: '10.00'
      });
      await application.close();
    });
  });

  describe('GET /households/:householdId/accounts/:accountId', () => {
    it('returns the visible account looked up within the URL household', async () => {
      mockedOperations.getVisibleAccount.mockResolvedValue(buildAccount());
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/accounts/account-1`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(serializedAccount);
      expect(mockedOperations.getVisibleAccount).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 'account-1');
      await application.close();
    });

    it('returns 404 when the account belongs to another household or is not visible', async () => {
      mockedOperations.getVisibleAccount.mockResolvedValue(null);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/accounts/account-of-household-b`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(404);
      expect(mockedOperations.getVisibleAccount).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 'account-of-household-b');
      await application.close();
    });
  });

  describe('PATCH /households/:householdId/accounts/:accountId', () => {
    it('updates the account scoped by household and caller, then returns the visible account', async () => {
      mockedOperations.updateAccount.mockResolvedValue(buildAccount());
      mockedOperations.getVisibleAccount.mockResolvedValue({ ...buildAccount(), name: 'Renamed' });
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'PATCH',
        url: `/households/${householdAId}/accounts/account-1`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { name: 'Renamed' }
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ...serializedAccount, name: 'Renamed' });
      expect(mockedOperations.updateAccount).toHaveBeenCalledWith(expect.anything(), householdAId, 'account-1', authenticatedUser.sub, { name: 'Renamed' });
      await application.close();
    });

    it('maps an account of another household to 404 with the stable error code', async () => {
      mockedOperations.updateAccount.mockRejectedValue(new HouseholdAccountServiceError('ACCOUNT_NOT_FOUND', 'Account not found'));
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'PATCH',
        url: `/households/${householdAId}/accounts/account-of-household-b`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { name: 'Renamed' }
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().code).toBe('ACCOUNT_NOT_FOUND');
      expect(mockedOperations.updateAccount).toHaveBeenCalledWith(expect.anything(), householdAId, 'account-of-household-b', authenticatedUser.sub, { name: 'Renamed' });
      await application.close();
    });
  });
});
