import { Builder } from 'builder-pattern';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { loadAuthConfig } from '../lib/auth-config.js';
import { issuedInvoiceFinancialScope } from '../services/invoice-financial-scope.js';

describe('advisorInsightRoutes()', () => {
  let application: FastifyInstance;
  let database: PrismaClient;
  let token: string;
  const headers = { 'x-ksef-environment': 'TEST' };
  beforeEach(async () => {
    vi.stubEnv('ADVISOR_ENABLED', 'true');
    vi.stubEnv('CORS_ORIGIN', 'http://localhost:3000');
    database = Builder<PrismaClient>()
      .companyMembership({ findUnique: vi.fn().mockResolvedValue({ id: 'membership', role: 'VIEWER', company: { advisorPolicy: null } }) } as never)
      .advisorInsightDismissal({ findMany: vi.fn().mockResolvedValue([]), upsert: vi.fn().mockResolvedValue({}) } as never)
      .invoice({ findFirst: vi.fn().mockResolvedValue({ id: 'issued', invoiceNumber: 'FV/1' }) } as never)
      .incomingInvoice({ findFirst: vi.fn().mockResolvedValue(null) } as never)
      .build();
    application = await buildApp({ logger: false, prismaClient: database, householdDatabaseClient: {} as never,
      authConfig: loadAuthConfig({ NODE_ENV: 'test', JWT_SECRET: 'access-test-secret', JWT_REFRESH_SECRET: 'refresh-test-secret' }) });
    await application.ready();
    // The decorated Fastify JWT namespace contains the access signer at runtime.
    const jwt = application.jwt as unknown as { access: { sign: (payload: object) => string } };
    token = jwt.access.sign({ sub: 'user', email: 'user@example.com', companies: [] });
  });
  afterEach(async () => { await application.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('returns document evidence for a VIEWER without exposing any action capable of changing accounts', async () => {
    const response = await application.inject({ method: 'GET', url: '/companies/company/advisor/insights?view=invoices', cookies: { auth_token: token }, headers });
    expect(response.json()).toEqual({ key: 'rejected-invoice', version: 1, title: 'Odrzucona faktura KSeF',
      description: 'Sprawdź przyczynę odrzucenia na dokumencie. Doradca nie zmienia ani nie wysyła faktur.',
      evidence: [{ kind: 'outgoing', id: 'issued', title: 'FV/1' }] });
    expect(database.invoice.findFirst).toHaveBeenCalledWith({
      where: { companyId: 'company', environment: 'TEST', status: 'ISSUED',
        ksefStates: { some: { environment: 'TEST', status: 'REJECTED' } } },
      orderBy: [{ issueDate: 'desc' }, { id: 'asc' }], select: { id: true, invoiceNumber: true },
    });
    expect(database.advisorInsightDismissal.upsert).not.toHaveBeenCalled();
  });

  it('persists only the current membership/environment/version and hides dismissed facts there', async () => {
    const dismissal = database.advisorInsightDismissal;
    const saved = await application.inject({ method: 'POST', url: '/companies/company/advisor/insights/rejected-invoice/dismiss',
      cookies: { auth_token: token }, headers: { ...headers, origin: 'http://localhost:3000' } });
    expect(saved.statusCode).toBe(200);
    expect(dismissal.upsert).toHaveBeenCalledWith({
      where: { membershipId_environment_insightKey_version: { membershipId: 'membership', environment: 'TEST', insightKey: 'rejected-invoice', version: 1 } },
      create: { membershipId: 'membership', environment: 'TEST', insightKey: 'rejected-invoice', version: 1 }, update: {},
    });
    vi.mocked(database.invoice.findFirst).mockResolvedValueOnce({ id: 'issued', invoiceNumber: 'FV/1' } as never);
    vi.mocked(dismissal.findMany).mockResolvedValueOnce([{ insightKey: 'rejected-invoice' }] as never);
    const hidden = await application.inject({ method: 'GET', url: '/companies/company/advisor/insights?view=invoices', cookies: { auth_token: token }, headers });
    expect(hidden.statusCode).toBe(200);
    expect(hidden.json()).toEqual({ key: 'not-submitted-invoice', version: 1, title: 'Faktura bez wysyłki do KSeF',
      description: 'Sprawdź stan wysyłki na dokumencie; doradca nie wysyła faktur.', evidence: [{ kind: 'outgoing', id: 'issued', title: 'FV/1' }] });
    expect(dismissal.findMany).toHaveBeenCalledWith({ where: { membershipId: 'membership', environment: 'TEST', version: 1 }, select: { insightKey: true } });
    const otherEnvironment = await application.inject({ method: 'GET', url: '/companies/company/advisor/insights?view=invoices',
      cookies: { auth_token: token }, headers: { 'x-ksef-environment': 'PRODUCTION' } });
    expect(otherEnvironment.json().key).toBe('rejected-invoice');
    expect(dismissal.findMany).toHaveBeenCalledWith({ where: { membershipId: 'membership', environment: 'PRODUCTION', version: 1 }, select: { insightKey: true } });
  });

  it('does not read financial records without current company membership', async () => {
    vi.mocked(database.companyMembership.findUnique).mockResolvedValue(null);
    const response = await application.inject({ method: 'GET', url: '/companies/other-company/advisor/insights?view=invoices', cookies: { auth_token: token }, headers });
    expect(response.statusCode).toBe(403);
    expect(database.invoice.findFirst).not.toHaveBeenCalled();
  });

  it('returns no insight and refuses dismissal while the operator has disabled the advisor', async () => {
    vi.stubEnv('ADVISOR_ENABLED', 'false');
    const insight = await application.inject({ method: 'GET', url: '/companies/company/advisor/insights?view=invoices', cookies: { auth_token: token }, headers });
    expect(insight.statusCode).toBe(200);
    expect(insight.json()).toBeNull();
    expect(database.invoice.findFirst).not.toHaveBeenCalled();
    const dismissed = await application.inject({ method: 'POST', url: '/companies/company/advisor/insights/rejected-invoice/dismiss',
      cookies: { auth_token: token }, headers: { ...headers, origin: 'http://localhost:3000' } });
    expect(dismissed.statusCode).toBe(503);
    expect(dismissed.json().code).toBe('ADVISOR_DISABLED');
  });

  describe('GET /insights', () => {
    const request = (query: string) => application.inject({ method: 'GET', url: `/companies/company/advisor/insights?${query}`, cookies: { auth_token: token }, headers });

    it('looks for invoices never sent to KSeF when none was rejected', async () => {
      vi.mocked(database.invoice.findFirst).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'unsent', invoiceNumber: null } as never);
      expect((await request('view=dashboard')).json()).toEqual({ key: 'not-submitted-invoice', version: 1, title: 'Faktura bez wysyłki do KSeF',
        description: 'Sprawdź stan wysyłki na dokumencie; doradca nie wysyła faktur.', evidence: [{ kind: 'outgoing', id: 'unsent', title: 'unsent' }] });
      expect(database.invoice.findFirst).toHaveBeenLastCalledWith({
        where: { AND: [{ companyId: 'company', environment: 'TEST', status: 'ISSUED' }, { OR: [
          { ksefStates: { none: { environment: 'TEST' } } }, { ksefStates: { some: { environment: 'TEST', status: 'NOT_SENT' } } },
        ] }] }, orderBy: [{ issueDate: 'desc' }, { id: 'asc' }], select: { id: true, invoiceNumber: true },
      });
    });

    it('reports an incoming document waiting for review', async () => {
      vi.mocked(database.incomingInvoice.findFirst).mockResolvedValue({ id: 'incoming', invoiceNumber: 'IN/1' } as never);
      expect((await request('view=incoming')).json()).toEqual({ key: 'incoming-review', version: 1, title: 'Dokument do sprawdzenia',
        description: 'Sprawdź dane dokumentu przed potwierdzeniem. Doradca nie księguje dokumentów.', evidence: [{ kind: 'incoming', id: 'incoming', title: 'IN/1' }] });
      expect(database.incomingInvoice.findFirst).toHaveBeenCalledWith({
        where: { companyId: 'company', environment: 'TEST', status: { in: ['UPLOADED', 'OCR_PROCESSING', 'OCR_DONE', 'OCR_FAILED'] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: { id: true, invoiceNumber: true },
      });
      expect(database.invoice.findFirst).not.toHaveBeenCalled();
    });

    it('reports an outstanding contractor balance scoped to the company', async () => {
      const findFirst = vi.fn().mockResolvedValue({ id: 'contractor', name: 'Acme' });
      const groupBy = vi.fn().mockResolvedValue([{ currency: 'PLN', _sum: { totalGross: new Prisma.Decimal(10), paymentReceived: null } }]);
      Object.assign(database, { contractor: { findFirst } });
      Object.assign(database.invoice, { groupBy });
      expect((await request('view=contractors&contractorId=contractor')).json()).toEqual({ key: 'contractor-balance:contractor', version: 1,
        title: 'Saldo kontrahenta do sprawdzenia',
        description: 'Wystawione faktury dla Acme mają saldo do wyjaśnienia. Wpłaty są wartościami narastającymi, nie historią transakcji.',
        evidence: [{ kind: 'outgoing', id: 'issued', title: 'FV/1' }] });
      const where = { ...issuedInvoiceFinancialScope('company', 'TEST'), contractorId: 'contractor' };
      expect(findFirst).toHaveBeenCalledWith({ where: { id: 'contractor', companyId: 'company' }, select: { id: true, name: true } });
      expect(groupBy).toHaveBeenCalledWith({ by: ['currency'], where, _sum: { totalGross: true, paymentReceived: true } });
      expect(database.invoice.findFirst).toHaveBeenCalledWith({ where, orderBy: [{ issueDate: 'desc' }, { id: 'asc' }], select: { id: true, invoiceNumber: true } });
    });

    it('rejects a contractor of another company', async () => {
      Object.assign(database, { contractor: { findFirst: vi.fn().mockResolvedValue(null) } });
      const response = await request('view=contractors&contractorId=foreign');
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ code: 'CONTRACTOR_NOT_FOUND', message: 'Contractor is unavailable in this company' });
    });
  });

  describe('POST /insights/:key/dismiss', () => {
    const dismiss = (key: string) => application.inject({ method: 'POST', url: `/companies/company/advisor/insights/${key}/dismiss`,
      cookies: { auth_token: token }, headers: { ...headers, origin: 'http://localhost:3000' } });

    it('dismisses a contractor balance only for a contractor of the company', async () => {
      const findFirst = vi.fn().mockResolvedValueOnce({ id: 'contractor' }).mockResolvedValueOnce(null);
      Object.assign(database, { contractor: { findFirst } });
      expect((await dismiss('contractor-balance:contractor')).json()).toEqual({ dismissed: true });
      expect(findFirst).toHaveBeenCalledWith({ where: { id: 'contractor', companyId: 'company' }, select: { id: true } });
      const foreign = await dismiss('contractor-balance:foreign');
      expect(foreign.statusCode).toBe(404);
      expect(foreign.json()).toEqual({ code: 'CONTRACTOR_NOT_FOUND', message: 'Contractor is unavailable in this company' });
      expect(database.advisorInsightDismissal.upsert).toHaveBeenCalledTimes(1);
    });

    it('rejects an unknown insight key', async () => {
      const response = await dismiss('unknown');
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ code: 'INVALID_REQUEST', message: 'Invalid advisor request' });
      expect(database.advisorInsightDismissal.upsert).not.toHaveBeenCalled();
    });
  });
});
