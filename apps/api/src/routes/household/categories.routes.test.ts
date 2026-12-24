import { HouseholdCategoryServiceError } from '@ksiegowy/household-service';
import type * as HouseholdService from '@ksiegowy/household-service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatedUser, buildHouseholdTestApplication, householdAId, householdBId, mutationHeaders, signAccessToken } from '../tenant-isolation-fixtures.js';

const mockedOperations = vi.hoisted(() => ({
  listCategories: vi.fn(),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
  listRules: vi.fn(),
  createRule: vi.fn(),
  deleteRule: vi.fn()
}));

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mockedOperations
}));

const category = {
  id: 'category-1',
  householdId: householdAId,
  name: 'Groceries',
  parentCategoryId: null,
  cashFlowTreatment: 'STANDARD',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z')
};
const serializedCategory = { ...category, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' };
const rule = {
  id: 'rule-1',
  householdId: householdAId,
  matchType: 'EXACT',
  payeePattern: 'Biedronka',
  categoryId: 'category-1',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z')
};
const serializedRule = { ...rule, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' };

const guardedRoutes = [
  { method: 'GET', path: 'categories' },
  { method: 'POST', path: 'categories', payload: { name: 'Groceries' } },
  { method: 'PATCH', path: 'categories/category-1', payload: { name: 'Food' } },
  { method: 'DELETE', path: 'categories/category-1' },
  { method: 'GET', path: 'categorization-rules' },
  { method: 'POST', path: 'categorization-rules', payload: { matchType: 'EXACT', payeePattern: 'Biedronka', categoryId: 'category-1' } },
  { method: 'DELETE', path: 'categorization-rules/rule-1' }
] as const;

describe('household categories routes', () => {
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

  describe('GET /households/:householdId/categories', () => {
    it('lists the categories of the URL household', async () => {
      mockedOperations.listCategories.mockResolvedValue([category]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/categories`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([serializedCategory]);
      expect(mockedOperations.listCategories).toHaveBeenCalledWith(expect.anything(), householdAId);
      await application.close();
    });
  });

  describe('POST /households/:householdId/categories', () => {
    it('creates the category inside the URL household', async () => {
      mockedOperations.createCategory.mockResolvedValue(category);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'POST',
        url: `/households/${householdAId}/categories`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { name: 'Groceries' }
      });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual(serializedCategory);
      expect(mockedOperations.createCategory).toHaveBeenCalledWith(expect.anything(), { householdId: householdAId, name: 'Groceries' });
      await application.close();
    });

    it('maps a parent category of another household to 404', async () => {
      mockedOperations.createCategory.mockRejectedValue(new HouseholdCategoryServiceError('PARENT_CATEGORY_NOT_FOUND', 'Parent category not found'));
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'POST',
        url: `/households/${householdAId}/categories`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { name: 'Child', parentCategoryId: 'category-of-household-b' }
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().code).toBe('PARENT_CATEGORY_NOT_FOUND');
      expect(mockedOperations.createCategory).toHaveBeenCalledWith(expect.anything(), { householdId: householdAId, name: 'Child', parentCategoryId: 'category-of-household-b' });
      await application.close();
    });
  });

  describe('PATCH /households/:householdId/categories/:categoryId', () => {
    it('updates the category scoped by the URL household', async () => {
      mockedOperations.updateCategory.mockResolvedValue({ ...category, name: 'Food' });
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'PATCH',
        url: `/households/${householdAId}/categories/category-1`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { name: 'Food' }
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ...serializedCategory, name: 'Food' });
      expect(mockedOperations.updateCategory).toHaveBeenCalledWith(expect.anything(), householdAId, 'category-1', { name: 'Food' });
      await application.close();
    });

    it('maps a category of another household to 404', async () => {
      mockedOperations.updateCategory.mockRejectedValue(new HouseholdCategoryServiceError('CATEGORY_NOT_FOUND', 'Category not found'));
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'PATCH',
        url: `/households/${householdAId}/categories/category-of-household-b`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { name: 'Food' }
      });

      expect(response.statusCode).toBe(404);
      expect(mockedOperations.updateCategory).toHaveBeenCalledWith(expect.anything(), householdAId, 'category-of-household-b', { name: 'Food' });
      await application.close();
    });
  });

  describe('DELETE /households/:householdId/categories/:categoryId', () => {
    it('deletes the category scoped by the URL household', async () => {
      mockedOperations.deleteCategory.mockResolvedValue(undefined);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'DELETE', url: `/households/${householdAId}/categories/category-1`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(204);
      expect(mockedOperations.deleteCategory).toHaveBeenCalledWith(expect.anything(), householdAId, 'category-1');
      await application.close();
    });
  });

  describe('GET /households/:householdId/categorization-rules', () => {
    it('lists the rules of the URL household', async () => {
      mockedOperations.listRules.mockResolvedValue([rule]);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/categorization-rules`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([serializedRule]);
      expect(mockedOperations.listRules).toHaveBeenCalledWith(expect.anything(), householdAId);
      await application.close();
    });
  });

  describe('POST /households/:householdId/categorization-rules', () => {
    it('creates the rule inside the URL household', async () => {
      mockedOperations.createRule.mockResolvedValue(rule);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'POST',
        url: `/households/${householdAId}/categorization-rules`,
        headers: mutationHeaders,
        cookies: { auth_token: signAccessToken(application) },
        payload: { matchType: 'EXACT', payeePattern: 'Biedronka', categoryId: 'category-1' }
      });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual(serializedRule);
      expect(mockedOperations.createRule).toHaveBeenCalledWith(expect.anything(), { householdId: householdAId, matchType: 'EXACT', payeePattern: 'Biedronka', categoryId: 'category-1' });
      await application.close();
    });
  });

  describe('DELETE /households/:householdId/categorization-rules/:ruleId', () => {
    it('deletes the rule scoped by the URL household', async () => {
      mockedOperations.deleteRule.mockResolvedValue(undefined);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'DELETE', url: `/households/${householdAId}/categorization-rules/rule-1`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(204);
      expect(mockedOperations.deleteRule).toHaveBeenCalledWith(expect.anything(), householdAId, 'rule-1');
      await application.close();
    });

    it('maps a missing or foreign-household rule to 404 without echoing identifiers', async () => {
      mockedOperations.deleteRule.mockRejectedValue(new HouseholdCategoryServiceError('RULE_NOT_FOUND', 'Categorization rule not found'));
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'DELETE', url: `/households/${householdAId}/categorization-rules/rule-of-household-b`, headers: mutationHeaders, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: 'RULE_NOT_FOUND', message: 'Categorization rule not found' });
      expect(JSON.stringify(response.json())).not.toContain('rule-of-household-b');
      expect(mockedOperations.deleteRule).toHaveBeenCalledWith(expect.anything(), householdAId, 'rule-of-household-b');
      await application.close();
    });
  });
});
