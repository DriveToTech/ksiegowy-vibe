import { Prisma } from '@prisma/client';
import type * as HouseholdService from '@ksiegowy/household-service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatedUser, buildHouseholdTestApplication, householdAId, householdBId, signAccessToken } from '../tenant-isolation-fixtures.js';

const mockedOperations = vi.hoisted(() => ({
  calculateSafeToSpend: vi.fn(),
  getMonthlyInOutSummary: vi.fn(),
  listEnvelopesWithSpend: vi.fn(),
  listUpcomingCommitments: vi.fn(),
  listVisibleAccounts: vi.fn()
}));

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mockedOperations
}));

const account = {
  id: 'account-1',
  householdId: householdAId,
  name: 'Current',
  type: 'CURRENT',
  accountNumberMask: null,
  visibility: 'SHARED',
  ownerUserId: null,
  openingBalance: new Prisma.Decimal('0.00'),
  creditLimit: null,
  statementDay: null,
  balance: '1000.00',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z')
};
const envelope = {
  id: 'envelope-1',
  householdId: householdAId,
  categoryId: 'category-1',
  categoryName: 'Groceries',
  monthlyLimit: new Prisma.Decimal('500.00'),
  spent: '120.00',
  remaining: '380.00',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z')
};
const upcomingCommitment = { id: 'commitment-1', name: 'Streaming', type: 'SUBSCRIPTION', amount: new Prisma.Decimal('49.99'), nextDueDate: new Date('2026-09-01T00:00:00.000Z'), daysUntilDue: 5 };
const monthlyInOut = [{ month: '2026-08', income: '300.00', expense: '100.00' }];

describe('household dashboard routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('GET /households/:householdId/dashboard', () => {
    it('rejects a request without a token and without database access', async () => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/dashboard` });

      expect(response.statusCode).toBe(401);
      expect(householdMembershipLookup).not.toHaveBeenCalled();
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      await application.close();
    });

    it('rejects a non-member with 403 and reads no household data', async () => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdBId}/dashboard`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(403);
      expect(response.json().message).toBe('Access denied');
      expect(householdMembershipLookup).toHaveBeenCalledWith({ where: { householdId_userId: { householdId: householdBId, userId: authenticatedUser.sub } } });
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      await application.close();
    });

    it('aggregates every dashboard section scoped by the URL household and caller', async () => {
      mockedOperations.listVisibleAccounts.mockResolvedValue([account]);
      mockedOperations.calculateSafeToSpend.mockResolvedValue('700.00');
      mockedOperations.listEnvelopesWithSpend.mockResolvedValue([envelope]);
      mockedOperations.listUpcomingCommitments.mockResolvedValue([upcomingCommitment]);
      mockedOperations.getMonthlyInOutSummary.mockResolvedValue(monthlyInOut);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/dashboard?month=2026-08`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        accounts: [{ ...account, openingBalance: '0', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }],
        safeToSpend: '700.00',
        moneyIn: '300.00',
        moneyOut: '100.00',
        netWorth: '1000.00',
        netWorthChangePercent: '25.00',
        savingsRatePercent: '66.67',
        savingsAmountThisMonth: '200.00',
        envelopes: [{ ...envelope, monthlyLimit: '500', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }],
        upcomingCommitments: [{ id: 'commitment-1', name: 'Streaming', type: 'SUBSCRIPTION', amount: '49.99', nextDueDate: '2026-09-01', daysUntilDue: 5 }],
        monthlyInOut
      });
      expect(mockedOperations.listVisibleAccounts).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub);
      expect(mockedOperations.calculateSafeToSpend).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, '2026-08');
      expect(mockedOperations.listEnvelopesWithSpend).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, '2026-08');
      expect(mockedOperations.listUpcomingCommitments).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub);
      expect(mockedOperations.getMonthlyInOutSummary).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 6, '2026-08');
      await application.close();
    });
  });
});
