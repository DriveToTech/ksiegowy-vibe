import { describe, expect, it, vi } from 'vitest';
import { invoiceBody, requestOutgoingInvoiceRoute, storedInvoice } from './outgoing-route-fixtures.js';

describe('GET /companies/:companyId/invoices (items)', () => {
  it('serializes each list item', async () => {
    const listed = { ...storedInvoice, ksefStates: [{ status: 'QUEUED', ksefReference: null }], contractor: { id: 'contractor-1', name: 'Buyer', nip: null } };

    const response = await requestOutgoingInvoiceRoute({
      invoice: {
        count: vi.fn().mockResolvedValue(1),
        aggregate: vi.fn().mockResolvedValue({ _sum: { totalGross: null } }),
        findMany: vi.fn().mockResolvedValue([listed]),
      },
    }, { method: 'GET', path: '' });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual([{
      id: 'invoice-1',
      companyId: 'company-1',
      environment: 'TEST',
      contractorId: 'contractor-1',
      invoiceNumber: 'FV/1/2026',
      status: 'ISSUED',
      invoiceType: 'VAT',
      issueDate: '2026-05-01',
      totalNet: '100',
      totalVat: '23',
      totalGross: '123',
      currency: 'PLN',
      ksefStatus: 'pending',
      issuedAt: null,
      createdAt: '2026-05-01T08:00:00.000Z',
      updatedAt: '2026-05-01T08:00:00.000Z',
      contractor: { id: 'contractor-1', name: 'Buyer', nip: null },
    }]);
  });
});

describe('GET /companies/:companyId/invoices/:id', () => {
  it('returns the invoice', async () => {
    const response = await requestOutgoingInvoiceRoute(
      { invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice) } },
      { method: 'GET', path: '/invoice-1' },
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(invoiceBody);
  });

  it('answers 404 for an invoice of another company', async () => {
    const response = await requestOutgoingInvoiceRoute(
      { invoice: { findUnique: vi.fn().mockResolvedValue({ ...storedInvoice, companyId: 'company-2' }) } },
      { method: 'GET', path: '/invoice-1' },
    );

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'Invoice not found' });
  });
});

describe('POST /companies/:companyId/invoices/:id/payment', () => {
  it('records the payment', async () => {
    const update = vi.fn().mockResolvedValue({ ...storedInvoice, paymentReceived: '10' });

    const response = await requestOutgoingInvoiceRoute(
      { invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice), update } },
      { method: 'POST', path: '/invoice-1/payment', payload: { amount: '10' } },
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ...invoiceBody, paymentReceived: '10' });
    expect(update).toHaveBeenCalledWith({ where: { id: 'invoice-1' }, data: { paymentReceived: '10' }, include: expect.any(Object) });
  });

  it('answers 409 for a draft', async () => {
    const response = await requestOutgoingInvoiceRoute(
      { invoice: { findUnique: vi.fn().mockResolvedValue({ ...storedInvoice, status: 'DRAFT' }) } },
      { method: 'POST', path: '/invoice-1/payment', payload: { amount: '10' } },
    );

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ statusCode: 409, error: 'Conflict', message: 'Cannot record payment for invoice with status DRAFT' });
  });
});
