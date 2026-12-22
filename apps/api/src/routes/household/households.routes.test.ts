import type * as HouseholdService from '@ksiegowy/household-service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatedUser, buildHouseholdTestApplication, householdAId, householdBId, mutationHeaders, signAccessToken } from '../tenant-isolation-fixtures.js';

const mockedOperations = vi.hoisted(() => ({
  listHouseholdsForUser: vi.fn(),
  createHousehold: vi.fn(),
  getHousehold: vi.fn(),
  listHouseholdMembers: vi.fn()
}));

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mockedOperations
}));

const household = { id: householdAId, name: 'Home', currency: 'PLN', createdAt: new Date('2026-01-01T00:00:00.000Z'), updatedAt: new Date('2026-01-02T00:00:00.000Z') };
const serializedHousehold = { ...household, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' };

const authenticatedRoutes = [
  { method: 'GET', url: '/households' },
  { method: 'POST', url: '/households', payload: { name: 'Home' } },
  { method: 'GET', url: `/households/${householdAId}` },
  { method: 'GET', url: `/households/${householdAId}/members` }
] as const;
const memberOnlyRoutes = [
  { method: 'GET', path: '' },
  { method: 'GET', path: '/members' }
] as const;

describe('household households routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('every route()', () => {
    it.each(authenticatedRoutes)('rejects $method $url without a token and without database access', async ({ method, url, ...rest }) => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();

      const response = await application.inject({ method, url, headers: mutationHeaders, ...('payload' in rest ? { payload: rest.payload } : {}) });

      expect(response.statusCode).toBe(401);
      expect(householdMembershipLookup).not.toHaveBeenCalled();
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      await application.close();
    });

    it.each(memberOnlyRoutes)('rejects $method /households/:householdId$path for a non-member with 403 and no data access', async ({ method, path }) => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();

      const response = await application.inject({ method, url: `/households/${householdBId}${path}`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(403);
      expect(response.json().message).toBe('Access denied');
      expect(householdMembershipLookup).toHaveBeenCalledWith({ where: { householdId_userId: { householdId: householdBId, userId: authenticatedUser.sub } } });
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      await application.close();
    });
  });

  describe('GET /households', () => {
    it('lists only the households of the authenticated user', async () => {
      mockedOperations.listHouseholdsForUser.mockResolvedValue([{ householdId: householdAId, role: 'OWNER', name: 'Home' }]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: '/households', cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([{ householdId: householdAId, role: 'OWNER', name: 'Home' }]);
      expect(mockedOperations.listHouseholdsForUser).toHaveBeenCalledWith(expect.anything(), authenticatedUser.sub);
      await application.close();
    });
  });

  describe('POST /households', () => {
    it('creates the household owned by the authenticated user', async () => {
      mockedOperations.createHousehold.mockResolvedValue({ household });
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'POST',
        url: '/households',
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { name: 'Home', currency: 'PLN' }
      });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual(serializedHousehold);
      expect(mockedOperations.createHousehold).toHaveBeenCalledWith(expect.anything(), {
        name: 'Home',
        currency: 'PLN',
        ownerUserId: authenticatedUser.sub,
        ownerUserEmail: authenticatedUser.email,
        ownerDisplayName: authenticatedUser.name
      });
      await application.close();
    });
  });

  describe('GET /households/:householdId', () => {
    it('returns the household to a member', async () => {
      mockedOperations.getHousehold.mockResolvedValue(household);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(serializedHousehold);
      expect(mockedOperations.getHousehold).toHaveBeenCalledWith(expect.anything(), householdAId);
      await application.close();
    });
  });

  describe('GET /households/:householdId/members', () => {
    it('lists the members of the URL household to a member', async () => {
      const member = { userId: authenticatedUser.sub, role: 'OWNER', displayName: 'User A', userEmail: authenticatedUser.email };
      mockedOperations.listHouseholdMembers.mockResolvedValue([member]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/members`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([member]);
      expect(mockedOperations.listHouseholdMembers).toHaveBeenCalledWith(expect.anything(), householdAId);
      await application.close();
    });
  });
});
