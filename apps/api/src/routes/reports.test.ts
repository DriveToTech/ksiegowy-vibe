import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { buildMembershipLookup, buildTestApplication, companyAId, companyBId, signAccessToken } from './tenant-isolation-fixtures.js';

describe('GET /companies/:companyId/reports/vat-register', () => {
  const url = (companyId: string, query = '') => `/companies/${companyId}/reports/vat-register${query}`;

  it('returns 401 without a token', async () => {
    const findMany = vi.fn();
    const application = await buildTestApplication({ invoice: { findMany } });

    const response = await application.inject({ method: 'GET', url: url(companyAId) });

    expect(response.statusCode).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 and reads no invoices for a company the user is not a member of', async () => {
    const findMany = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, invoice: { findMany } });

    const response = await application.inject({
      method: 'GET',
      url: url(companyBId),
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(404);
    expect(findMany).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns the issued invoices of the member company only, scoped by company and environment', async () => {
    const findMany = vi.fn(async () => [
      {
        invoiceNumber: 'FV/1/2026',
        issueDate: new Date('2026-02-10T00:00:00.000Z'),
        buyerName: 'Buyer, Ltd',
        buyerNip: '1234563218',
        totalNet: new Prisma.Decimal('100.00'),
        totalVat: new Prisma.Decimal('23.00'),
        totalGross: new Prisma.Decimal('123.00'),
        ksefStates: [{ ksefReference: 'KSEF-1' }],
        vatBreakdown: [{ vatRate: '23', netAmount: new Prisma.Decimal('100.00'), vatAmount: new Prisma.Decimal('23.00') }]
      }
    ]);
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, invoice: { findMany } });

    const response = await application.inject({
      method: 'GET',
      url: url(companyAId, '?from=2026-02&to=2026-03'),
      headers: { 'x-ksef-environment': 'TEST' },
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: [
        {
          invoiceNumber: 'FV/1/2026',
          issueDate: '2026-02-10',
          buyerName: 'Buyer, Ltd',
          buyerNip: '1234563218',
          totalNet: '100',
          totalVat: '23',
          totalGross: '123',
          ksefReference: 'KSEF-1',
          vatBreakdown: [{ vatRate: '23', netAmount: '100', vatAmount: '23' }]
        }
      ],
      total: 1,
      from: '2026-02',
      to: '2026-03'
    });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        companyId: companyAId,
        environment: 'TEST',
        status: 'ISSUED',
        issueDate: { gte: new Date('2026-02-01T00:00:00.000Z'), lte: new Date('2026-03-31T23:59:59.999Z') }
      },
      orderBy: { issueDate: 'asc' },
      include: { vatBreakdown: true, ksefStates: { where: { environment: 'TEST' }, select: { ksefReference: true } } }
    });
    await application.close();
  });

  it('exports CSV with a download header for the member company', async () => {
    const findMany = vi.fn(async () => []);
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, invoice: { findMany } });

    const response = await application.inject({
      method: 'GET',
      url: url(companyAId, '?format=csv'),
      headers: { 'x-ksef-environment': 'TEST' },
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(response.headers['content-disposition']).toBe('attachment; filename="rejestr-vat-all-all.csv"');
    await application.close();
  });
});
