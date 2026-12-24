import { Prisma } from '@prisma/client';
import { HouseholdTransactionServiceError } from '@ksiegowy/household-service';
import type * as HouseholdService from '@ksiegowy/household-service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatedUser, buildHouseholdTestApplication, householdAId, householdBId, mutationHeaders, signAccessToken } from '../tenant-isolation-fixtures.js';

const mockedOperations = vi.hoisted(() => ({
  listTransactions: vi.fn(),
  createTransaction: vi.fn(),
  createTransfer: vi.fn(),
  getVisibleTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  recategorizeTransaction: vi.fn(),
  deleteTransaction: vi.fn()
}));

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mockedOperations
}));

const transaction = {
  id: 'transaction-1',
  householdId: householdAId,
  accountId: 'account-1',
  categoryId: 'category-1',
  payee: 'Biedronka',
  payerUserId: authenticatedUser.sub,
  bankDescription: null,
  amount: new Prisma.Decimal('-42.50'),
  date: new Date('2026-08-29T00:00:00.000Z'),
  tag: null,
  note: null,
  isRecurring: false,
  commitmentId: null,
  goalMovementId: null,
  categorizationSource: 'MANUAL',
  importBatchId: null,
  transferGroupId: null,
  createdAt: new Date('2026-08-29T10:00:00.000Z'),
  updatedAt: new Date('2026-08-29T11:00:00.000Z')
};
const serializedTransaction = { ...transaction, amount: '-42.5', date: '2026-08-29', createdAt: '2026-08-29T10:00:00.000Z', updatedAt: '2026-08-29T11:00:00.000Z' };

const createTransactionPayload = { accountId: 'account-1', payee: 'Biedronka', amount: '-42.50', date: '2026-08-29' };
const createTransferPayload = { fromAccountId: 'account-1', toAccountId: 'account-2', amount: '10.00', date: '2026-08-29' };

const guardedRoutes = [
  { method: 'GET', path: 'transactions' },
  { method: 'POST', path: 'transactions', payload: createTransactionPayload },
  { method: 'POST', path: 'transfers', payload: createTransferPayload },
  { method: 'GET', path: 'transactions/transaction-1' },
  { method: 'PATCH', path: 'transactions/transaction-1', payload: { note: 'changed' } },
  { method: 'PATCH', path: 'transactions/transaction-1/recategorize', payload: { categoryId: 'category-2' } },
  { method: 'DELETE', path: 'transactions/transaction-1' }
] as const;

describe('household transactions routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('every route()', () => {
    it.each(guardedRoutes)('rejects $method /households/:householdId/$path without a token and without database access', async ({ method, path, ...rest }) => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();

      const response = await application.inject({ method, url: `/households/${householdAId}/${path}`, headers: mutationHeaders, ...('payload' in rest ? { payload: rest.payload } : {}) });

      expect(response.statusCode).toBe(401);
      expect(householdMembershipLookup).not.toHaveBeenCalled();
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      await application.close();
    });

    it.each(guardedRoutes)('rejects $method /households/:householdId/$path for a non-member with 403 and no data access', async ({ method, path, ...rest }) => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method,
        url: `/households/${householdBId}/${path}`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        ...('payload' in rest ? { payload: rest.payload } : {})
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().message).toBe('Access denied');
      expect(householdMembershipLookup).toHaveBeenCalledWith({ where: { householdId_userId: { householdId: householdBId, userId: authenticatedUser.sub } } });
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      await application.close();
    });
  });

  describe('GET /households/:householdId/transactions', () => {
    it('lists transactions scoped by household and caller with the parsed filters', async () => {
      mockedOperations.listTransactions.mockResolvedValue({ data: [transaction], total: 1, page: 1, limit: 50, moneyIn: '0.00', moneyOut: '42.50' });
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/transactions?accountId=account-1`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ data: [serializedTransaction], total: 1, page: 1, limit: 50, moneyIn: '0.00', moneyOut: '42.50' });
      expect(mockedOperations.listTransactions).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, { accountId: 'account-1', page: 1, limit: 50 });
      await application.close();
    });
  });

  describe('POST /households/:householdId/transactions', () => {
    it('creates the transaction inside the URL household', async () => {
      mockedOperations.createTransaction.mockResolvedValue(transaction);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'POST', url: `/households/${householdAId}/transactions`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) }, payload: createTransactionPayload });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual(serializedTransaction);
      expect(mockedOperations.createTransaction).toHaveBeenCalledWith(expect.anything(), { householdId: householdAId, userId: authenticatedUser.sub, ...createTransactionPayload });
      await application.close();
    });

    it('maps an account of another household to 404', async () => {
      mockedOperations.createTransaction.mockRejectedValue(new HouseholdTransactionServiceError('ACCOUNT_NOT_FOUND', 'Account not found'));
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'POST',
        url: `/households/${householdAId}/transactions`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { ...createTransactionPayload, accountId: 'account-of-household-b' }
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().code).toBe('ACCOUNT_NOT_FOUND');
      expect(mockedOperations.createTransaction).toHaveBeenCalledWith(expect.anything(), { householdId: householdAId, userId: authenticatedUser.sub, ...createTransactionPayload, accountId: 'account-of-household-b' });
      await application.close();
    });
  });

  describe('POST /households/:householdId/transfers', () => {
    it('creates both transfer legs inside the URL household', async () => {
      const incoming = { ...transaction, id: 'transaction-2', accountId: 'account-2', amount: new Prisma.Decimal('10.00'), transferGroupId: 'transfer-1' };
      mockedOperations.createTransfer.mockResolvedValue([{ ...transaction, amount: new Prisma.Decimal('-10.00'), transferGroupId: 'transfer-1' }, incoming]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'POST', url: `/households/${householdAId}/transfers`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) }, payload: createTransferPayload });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual([
        { ...serializedTransaction, amount: '-10', transferGroupId: 'transfer-1' },
        { ...serializedTransaction, id: 'transaction-2', accountId: 'account-2', amount: '10', transferGroupId: 'transfer-1' }
      ]);
      expect(mockedOperations.createTransfer).toHaveBeenCalledWith(expect.anything(), { householdId: householdAId, userId: authenticatedUser.sub, ...createTransferPayload });
      await application.close();
    });
  });

  describe('GET /households/:householdId/transactions/:transactionId', () => {
    it('returns the visible transaction looked up within the URL household', async () => {
      mockedOperations.getVisibleTransaction.mockResolvedValue(transaction);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/transactions/transaction-1`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(serializedTransaction);
      expect(mockedOperations.getVisibleTransaction).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 'transaction-1');
      await application.close();
    });

    it('returns 404 when the transaction belongs to another household or is not visible', async () => {
      mockedOperations.getVisibleTransaction.mockResolvedValue(null);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/transactions/transaction-of-household-b`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(404);
      expect(mockedOperations.getVisibleTransaction).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 'transaction-of-household-b');
      await application.close();
    });
  });

  describe('PATCH /households/:householdId/transactions/:transactionId', () => {
    it('updates the transaction scoped by household and caller', async () => {
      mockedOperations.updateTransaction.mockResolvedValue({ ...transaction, note: 'changed' });
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'PATCH', url: `/households/${householdAId}/transactions/transaction-1`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) }, payload: { note: 'changed' } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ...serializedTransaction, note: 'changed' });
      expect(mockedOperations.updateTransaction).toHaveBeenCalledWith(expect.anything(), householdAId, 'transaction-1', authenticatedUser.sub, { note: 'changed' });
      await application.close();
    });

    it('maps a transaction of another household to 404', async () => {
      mockedOperations.updateTransaction.mockRejectedValue(new HouseholdTransactionServiceError('TRANSACTION_NOT_FOUND', 'Transaction not found'));
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'PATCH', url: `/households/${householdAId}/transactions/transaction-of-household-b`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) }, payload: { note: 'changed' } });

      expect(response.statusCode).toBe(404);
      expect(response.json().code).toBe('TRANSACTION_NOT_FOUND');
      expect(mockedOperations.updateTransaction).toHaveBeenCalledWith(expect.anything(), householdAId, 'transaction-of-household-b', authenticatedUser.sub, { note: 'changed' });
      await application.close();
    });
  });

  describe('PATCH /households/:householdId/transactions/:transactionId/recategorize', () => {
    it('recategorizes the transaction scoped by household and caller', async () => {
      mockedOperations.recategorizeTransaction.mockResolvedValue({ ...transaction, categoryId: 'category-2' });
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'PATCH',
        url: `/households/${householdAId}/transactions/transaction-1/recategorize`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { categoryId: 'category-2' }
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ...serializedTransaction, categoryId: 'category-2' });
      expect(mockedOperations.recategorizeTransaction).toHaveBeenCalledWith(expect.anything(), householdAId, 'transaction-1', authenticatedUser.sub, { categoryId: 'category-2' });
      await application.close();
    });
  });

  describe('DELETE /households/:householdId/transactions/:transactionId', () => {
    it('deletes the transaction scoped by household and caller', async () => {
      mockedOperations.deleteTransaction.mockResolvedValue(undefined);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'DELETE', url: `/households/${householdAId}/transactions/transaction-1`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(204);
      expect(mockedOperations.deleteTransaction).toHaveBeenCalledWith(expect.anything(), householdAId, 'transaction-1', authenticatedUser.sub);
      await application.close();
    });
  });
});
