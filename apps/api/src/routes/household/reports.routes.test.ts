import type * as HouseholdService from '@ksiegowy/household-service';
import type * as PdfTemplates from '@ksiegowy/pdf-templates';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatedUser, buildHouseholdTestApplication, householdAId, householdBId, signAccessToken } from '../tenant-isolation-fixtures.js';

const mockedOperations = vi.hoisted(() => ({
  getHouseholdReportSummary: vi.fn(),
  getHouseholdTaxReturnReport: vi.fn()
}));
const mockedPdf = vi.hoisted(() => ({ generateHouseholdReportPdf: vi.fn() }));

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mockedOperations
}));
vi.mock('@ksiegowy/pdf-templates', async () => ({
  ...(await vi.importActual<typeof PdfTemplates>('@ksiegowy/pdf-templates')),
  ...mockedPdf
}));

const range = 'from=2026-01-01&to=2026-12-31';
const summary = {
  from: '2026-01-01',
  to: '2026-12-31',
  cashFlow: { income: '100.00', spending: '20.00', surplus: '80.00', categories: [{ categoryId: 'category-1', categoryName: 'Groceries', income: '0.00', spending: '20.00' }] },
  categoryComparison: { basis: 'EQUIVALENT_PRIOR_YEAR', from: '2025-01-01', to: '2025-12-31', categories: [] },
  netWorth: { total: '100.00', accounts: [{ accountId: 'account-1', name: 'Cash', value: '100.00', openingBalanceBoundary: '2025-01-01', completeness: 'COMPLETE' }], investments: [], components: { accounts: '100.00', investments: '0.00' } },
  dataQuality: { status: 'COMPLETE', visibleOnly: true, missingInvestmentValuationCount: 0, accountOpeningBalanceBoundary: '2025-01-01', notes: [] }
};
const taxReturn = {
  from: '2026-01-01',
  to: '2026-12-31',
  ikzeContributions: [{ kind: 'IKZE_CONTRIBUTION', positionId: 'position-1', instrument: 'ETF World', date: '2026-03-01', amount: '100.00' }],
  totalIkzeContributions: '100.00',
  calculations: { annualLimit: null, ikzeHeadroom: null, taxLiability: null },
  informationalOnly: true,
  notice: 'Informational only'
};

const guardedRoutes = [
  { path: 'reports/summary' },
  { path: 'reports/tax-return' },
  { path: 'reports/export', query: '&format=csv' }
] as const;

describe('household reports routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('every route()', () => {
    it.each(guardedRoutes)('rejects GET /households/:householdId/$path without a token and without database access', async ({ path, ...rest }) => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/${path}?${range}${'query' in rest ? rest.query : ''}` });

      expect(response.statusCode).toBe(401);
      expect(householdMembershipLookup).not.toHaveBeenCalled();
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      expect(mockedPdf.generateHouseholdReportPdf).not.toHaveBeenCalled();
      await application.close();
    });

    it.each(guardedRoutes)('rejects GET /households/:householdId/$path for a non-member with 403 and no data access', async ({ path, ...rest }) => {
      const { application, householdMembershipLookup } = await buildHouseholdTestApplication();

      const response = await application.inject({
        method: 'GET',
        url: `/households/${householdBId}/${path}?${range}${'query' in rest ? rest.query : ''}`,
        cookies: { auth_token: signAccessToken(application) }
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().message).toBe('Access denied');
      expect(householdMembershipLookup).toHaveBeenCalledWith({ where: { householdId_userId: { householdId: householdBId, userId: authenticatedUser.sub } } });
      Object.values(mockedOperations).forEach((operation) => expect(operation).not.toHaveBeenCalled());
      expect(mockedPdf.generateHouseholdReportPdf).not.toHaveBeenCalled();
      await application.close();
    });
  });

  describe('GET /households/:householdId/reports/summary', () => {
    it('builds the summary scoped by household and caller', async () => {
      mockedOperations.getHouseholdReportSummary.mockResolvedValue(summary);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/reports/summary?${range}`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(summary);
      expect(mockedOperations.getHouseholdReportSummary).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, { from: '2026-01-01', to: '2026-12-31' });
      await application.close();
    });
  });

  describe('GET /households/:householdId/reports/tax-return', () => {
    it('builds the tax-return report scoped by household and caller', async () => {
      mockedOperations.getHouseholdTaxReturnReport.mockResolvedValue(taxReturn);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/reports/tax-return?${range}`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(taxReturn);
      expect(mockedOperations.getHouseholdTaxReturnReport).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, { from: '2026-01-01', to: '2026-12-31' });
      await application.close();
    });
  });

  describe('GET /households/:householdId/reports/export', () => {
    it('exports a CSV built from the report scoped by household and caller', async () => {
      mockedOperations.getHouseholdReportSummary.mockResolvedValue(summary);
      const { application } = await buildHouseholdTestApplication();

      const response = await application.inject({ method: 'GET', url: `/households/${householdAId}/reports/export?${range}&format=csv`, cookies: { auth_token: signAccessToken(application) } });

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(mockedOperations.getHouseholdReportSummary).toHaveBeenCalledWith(expect.anything(), householdAId, authenticatedUser.sub, { from: '2026-01-01', to: '2026-12-31', format: 'csv' });
      await application.close();
    });
  });
});
