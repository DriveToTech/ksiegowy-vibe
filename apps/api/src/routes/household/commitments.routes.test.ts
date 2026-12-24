import { Prisma } from '@prisma/client';
import type * as HouseholdService from '@ksiegowy/household-service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatedUser, buildHouseholdTestApplication, householdAId, householdBId, mutationHeaders, signAccessToken } from '../tenant-isolation-fixtures.js';

const mockedOperations = vi.hoisted(() => ({
  listCommitments: vi.fn(),
  listUpcomingCommitments: vi.fn(),
  createCommitment: vi.fn(),
  getCommitment: vi.fn(),
  updateCommitment: vi.fn(),
  calculateAmortizationSchedule: vi.fn()
}));

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mockedOperations
}));

const commitment = {
  id: 'commitment-1',
  householdId: householdAId,
  accountId: 'account-1',
  type: 'SUBSCRIPTION',
  name: 'Streaming',
  amount: new Prisma.Decimal('49.99'),
  billingFrequency: 'MONTHLY',
  nextDueDate: new Date('2026-09-01T00:00:00.000Z'),
  status: 'ACTIVE',
  provider: null,
  policyNumber: null,
  insuredObject: null,
  sumInsured: null,
  coverBreakdown: null,
  principal: null,
  outstandingBalance: null,
  interestRate: null,
  termMonths: null,
  isAutomatic: true,
  lastUsedAt: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z')
};
const serializedCommitment = {
  ...commitment,
  amount: '49.99',
  nextDueDate: '2026-09-01',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z'
};
const loan = { ...commitment, type: 'LOAN', principal: new Prisma.Decimal('1000'), interestRate: new Prisma.Decimal('0.1'), termMonths: 12 };

const guardedRoutes = [
  { method: 'GET', path: 'commitments' },
  { method: 'GET', path: 'commitments/upcoming' },
  { method: 'POST', path: 'commitments', payload: { accountId: 'account-1', type: 'SUBSCRIPTION', name: 'Streaming', amount: '49.99', billingFrequency: 'MONTHLY', nextDueDate: '2026-09-01' } },
  { method: 'GET', path: 'commitments/commitment-1' },
  { method: 'PATCH', path: 'commitments/commitment-1', payload: { status: 'PAUSED' } },
  { method: 'GET', path: 'commitments/commitment-1/amortization-schedule' }
] as const;

describe('household commitments routes', () => {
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

  describe('GET /households/:householdId/commitments', () => {
    it('lists commitments scoped by household and caller with the status filter', async () => {
      mockedOperations.listCommitments.mockResolvedValue([commitment]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/commitments?status=ACTIVE`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([serializedCommitment]);
      expect(mockedOperations.listCommitments).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 'ACTIVE');
      await application.close();
    });
  });

  describe('GET /households/:householdId/commitments/upcoming', () => {
    it('lists upcoming commitments scoped by household and caller', async () => {
      mockedOperations.listUpcomingCommitments.mockResolvedValue([{ ...commitment, daysUntilDue: 5 }]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/commitments/upcoming?withinDays=30`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([{ ...serializedCommitment, daysUntilDue: 5 }]);
      expect(mockedOperations.listUpcomingCommitments).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 30);
      await application.close();
    });
  });

  describe('POST /households/:householdId/commitments', () => {
    it('creates the commitment inside the URL household', async () => {
      mockedOperations.createCommitment.mockResolvedValue(commitment);
      const { application } = await buildHouseholdTestApplication();
      const payload = { accountId: 'account-1', type: 'SUBSCRIPTION', name: 'Streaming', amount: '49.99', billingFrequency: 'MONTHLY', nextDueDate: '2026-09-01' };

      const response = await application.inject({ method: 'POST', url: `/households/${householdAId}/commitments`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) }, payload });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual(serializedCommitment);
      expect(mockedOperations.createCommitment).toHaveBeenCalledWith(expect.anything(), { householdId: householdAId, userId: authenticatedUser.sub, ...payload });
      await application.close();
    });
  });

  describe('GET /households/:householdId/commitments/:commitmentId', () => {
    it('returns the commitment looked up within the URL household', async () => {
      mockedOperations.getCommitment.mockResolvedValue(commitment);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/commitments/commitment-1`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(serializedCommitment);
      expect(mockedOperations.getCommitment).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 'commitment-1');
      await application.close();
    });

    it('returns 404 when the commitment belongs to another household', async () => {
      mockedOperations.getCommitment.mockResolvedValue(null);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/commitments/commitment-of-household-b`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(404);
      expect(mockedOperations.getCommitment).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 'commitment-of-household-b');
      await application.close();
    });
  });

  describe('PATCH /households/:householdId/commitments/:commitmentId', () => {
    it('updates the commitment scoped by the URL household', async () => {
      mockedOperations.updateCommitment.mockResolvedValue({ ...commitment, status: 'PAUSED' });
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'PATCH',
        url: `/households/${householdAId}/commitments/commitment-1`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { status: 'PAUSED' }
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ...serializedCommitment, status: 'PAUSED' });
      expect(mockedOperations.updateCommitment).toHaveBeenCalledWith(expect.anything(), householdAId, 'commitment-1', { userId: authenticatedUser.sub, status: 'PAUSED' });
      await application.close();
    });
  });

  describe('GET /households/:householdId/commitments/:commitmentId/amortization-schedule', () => {
    it('computes the schedule for a loan looked up within the URL household', async () => {
      const schedule = [{ month: 1, payment: '87.92', principalPortion: '79.59', interestPortion: '8.33', remainingBalance: '920.41' }];
      mockedOperations.getCommitment.mockResolvedValue(loan);
      mockedOperations.calculateAmortizationSchedule.mockReturnValue(schedule);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/commitments/commitment-1/amortization-schedule`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(schedule);
      expect(mockedOperations.getCommitment).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, 'commitment-1');
      expect(mockedOperations.calculateAmortizationSchedule).toHaveBeenCalledWith('1000', '0.1', 12);
      await application.close();
    });

    it('returns 404 without computing a schedule when the commitment belongs to another household', async () => {
      mockedOperations.getCommitment.mockResolvedValue(null);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/commitments/commitment-of-household-b/amortization-schedule`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(404);
      expect(mockedOperations.calculateAmortizationSchedule).not.toHaveBeenCalled();
      await application.close();
    });
  });
});
