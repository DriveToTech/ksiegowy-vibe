import { Prisma } from '@prisma/client';
import type * as HouseholdService from '@ksiegowy/household-service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatedUser, buildHouseholdTestApplication, householdAId, householdBId, mutationHeaders, signAccessToken } from '../tenant-isolation-fixtures.js';

const mockedOperations = vi.hoisted(() => ({
  listEnvelopesWithSpend: vi.fn(),
  calculateSafeToSpend: vi.fn(),
  createEnvelope: vi.fn(),
  updateEnvelope: vi.fn(),
  deleteEnvelope: vi.fn()
}));

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mockedOperations
}));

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
const serializedEnvelope = { ...envelope, monthlyLimit: '500', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' };

const guardedRoutes = [
  { method: 'GET', path: 'envelopes' },
  { method: 'GET', path: 'envelopes/safe-to-spend' },
  { method: 'POST', path: 'envelopes', payload: { categoryId: 'category-1', monthlyLimit: '500.00' } },
  { method: 'PATCH', path: 'envelopes/envelope-1', payload: { monthlyLimit: '600.00' } },
  { method: 'DELETE', path: 'envelopes/envelope-1' }
] as const;

describe('household envelopes routes', () => {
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

  describe('GET /households/:householdId/envelopes', () => {
    it('lists envelopes scoped by household and caller for the requested month', async () => {
      mockedOperations.listEnvelopesWithSpend.mockResolvedValue([envelope]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/envelopes?month=2026-08`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([serializedEnvelope]);
      expect(mockedOperations.listEnvelopesWithSpend).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, '2026-08');
      await application.close();
    });
  });

  describe('GET /households/:householdId/envelopes/safe-to-spend', () => {
    it('calculates safe-to-spend scoped by household and caller', async () => {
      mockedOperations.calculateSafeToSpend.mockResolvedValue('1234.50');
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/envelopes/safe-to-spend?month=2026-08`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ safeToSpend: '1234.50' });
      expect(mockedOperations.calculateSafeToSpend).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, '2026-08');
      await application.close();
    });
  });

  describe('POST /households/:householdId/envelopes', () => {
    it('creates the envelope inside the URL household and returns it with spend', async () => {
      mockedOperations.createEnvelope.mockResolvedValue(envelope);
      mockedOperations.listEnvelopesWithSpend.mockResolvedValue([envelope]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'POST',
        url: `/households/${householdAId}/envelopes`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { categoryId: 'category-1', monthlyLimit: '500.00' }
      });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual(serializedEnvelope);
      expect(mockedOperations.createEnvelope).toHaveBeenCalledWith(expect.anything(), { householdId: householdAId, categoryId: 'category-1', monthlyLimit: '500.00' });
      expect(mockedOperations.listEnvelopesWithSpend).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub);
      await application.close();
    });
  });

  describe('PATCH /households/:householdId/envelopes/:envelopeId', () => {
    it('updates the envelope scoped by the URL household', async () => {
      mockedOperations.updateEnvelope.mockResolvedValue(envelope);
      mockedOperations.listEnvelopesWithSpend.mockResolvedValue([envelope]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'PATCH',
        url: `/households/${householdAId}/envelopes/envelope-1`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { monthlyLimit: '600.00' }
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(serializedEnvelope);
      expect(mockedOperations.updateEnvelope).toHaveBeenCalledWith(expect.anything(), householdAId, 'envelope-1', '600.00');
      await application.close();
    });
  });

  describe('DELETE /households/:householdId/envelopes/:envelopeId', () => {
    it('deletes the envelope scoped by the URL household', async () => {
      mockedOperations.deleteEnvelope.mockResolvedValue(undefined);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'DELETE', url: `/households/${householdAId}/envelopes/envelope-1`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(204);
      expect(mockedOperations.deleteEnvelope).toHaveBeenCalledWith(expect.anything(), householdAId, 'envelope-1');
      await application.close();
    });
  });
});
