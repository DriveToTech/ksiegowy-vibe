import { describe, expect, it, vi } from 'vitest';
import { invoiceBody, requestOutgoingInvoiceRoute, storedInvoice } from './outgoing-route-fixtures.js';

const serviceCalls = vi.hoisted(() => ({ createInvoiceDraft: vi.fn() }));

vi.mock('../../services/invoice-draft-creation.service.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createInvoiceDraft: serviceCalls.createInvoiceDraft,
}));

const payload = {
  contractorId: 'contractor-1',
  issueDate: '2026-05-01',
  lines: [{ position: 1, name: 'Service', quantity: '1', unitNetPrice: '100', vatRate: '23' }],
};

describe('POST /companies/:companyId/invoices', () => {
  it('answers 201 with the created draft', async () => {
    serviceCalls.createInvoiceDraft.mockResolvedValue({ id: 'invoice-1' });

    const response = await requestOutgoingInvoiceRoute({
      contractor: { findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1' }) },
      invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice) },
    }, { method: 'POST', path: '', payload });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(invoiceBody);
    expect(serviceCalls.createInvoiceDraft).toHaveBeenCalledWith(expect.anything(), {
      companyId: 'company-1',
      environment: 'TEST',
      contractorId: 'contractor-1',
      issueDate: '2026-05-01',
      currency: 'PLN',
      lines: [{ position: 1, name: 'Service', quantity: '1', unitNetPrice: '100', vatRate: '23' }],
    });
  });

  it('answers 404 for a contractor of another company', async () => {
    const response = await requestOutgoingInvoiceRoute(
      { contractor: { findUnique: vi.fn().mockResolvedValue({ companyId: 'company-2' }) } },
      { method: 'POST', path: '', payload },
    );

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'Contractor not found' });
  });

  it('answers 404 when the created draft cannot be read back', async () => {
    serviceCalls.createInvoiceDraft.mockResolvedValue({ id: 'invoice-1' });

    const response = await requestOutgoingInvoiceRoute({
      contractor: { findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1' }) },
      invoice: { findUnique: vi.fn().mockResolvedValue(null) },
    }, { method: 'POST', path: '', payload });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'Invoice not found after creation' });
  });
});

describe('PUT /companies/:companyId/invoices/:id (failures)', () => {
  it('answers 404 for a contractor of another company', async () => {
    const response = await requestOutgoingInvoiceRoute(
      { contractor: { findUnique: vi.fn().mockResolvedValue(null) } },
      { method: 'PUT', path: '/invoice-1', payload },
    );

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'Contractor not found' });
  });

  it('answers 409 for an issued invoice', async () => {
    const response = await requestOutgoingInvoiceRoute({
      contractor: { findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1' }) },
      invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice) },
    }, { method: 'PUT', path: '/invoice-1', payload });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ statusCode: 409, error: 'Conflict', message: 'Only DRAFT invoices can be edited (current status: ISSUED)' });
  });

  it.each([
    [[], 404, 'Not Found', 'Invoice not found'],
    [[{ status: 'ISSUING' }], 409, 'Conflict', 'Only DRAFT invoices can be edited (current status: ISSUING)'],
  ])('rechecks the locked row %j', async (lockedRows, statusCode, error, message) => {
    const transactionClient = { $queryRaw: vi.fn().mockResolvedValue(lockedRows) };

    const response = await requestOutgoingInvoiceRoute({
      contractor: { findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1' }) },
      invoice: { findUnique: vi.fn().mockResolvedValue({ ...storedInvoice, status: 'DRAFT' }) },
      $transaction: vi.fn((callback: (client: unknown) => unknown) => callback(transactionClient)),
    }, { method: 'PUT', path: '/invoice-1', payload });

    expect(response.statusCode).toBe(statusCode);
    expect(response.json()).toEqual({ statusCode, error, message });
  });
});

describe('POST /companies/:companyId/invoices/:id/revert-to-draft', () => {
  it('deletes the files and then resets the invoice', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 2 });
    const update = vi.fn().mockResolvedValue({ ...storedInvoice, status: 'DRAFT', invoiceNumber: null });

    const response = await requestOutgoingInvoiceRoute({
      invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice), update },
      fileRecord: { deleteMany },
    }, { method: 'POST', path: '/invoice-1/revert-to-draft' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ...invoiceBody, status: 'DRAFT', invoiceNumber: null });
    expect(deleteMany).toHaveBeenCalledWith({ where: { invoiceId: 'invoice-1' } });
    expect(deleteMany.mock.invocationCallOrder[0]!).toBeLessThan(update.mock.invocationCallOrder[0]!);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'invoice-1' },
      data: {
        status: 'DRAFT', invoiceNumber: null, issuedAt: null,
        sellerName: null, sellerNip: null, sellerAddress1: null, sellerAddress2: null,
        sellerEmail: null, sellerPhone: null, sellerBank: null, sellerAccount: null,
        buyerName: null, buyerNip: null, buyerAddress1: null, buyerAddress2: null,
      },
      include: expect.any(Object),
    });
  });

  it('answers 409 for an invoice already sent to KSeF', async () => {
    const response = await requestOutgoingInvoiceRoute(
      { invoice: { findUnique: vi.fn().mockResolvedValue({ ...storedInvoice, ksefStates: [{ status: 'SUBMITTED', ksefReference: null }] }) } },
      { method: 'POST', path: '/invoice-1/revert-to-draft' },
    );

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Only ISSUED invoices that have not been sent to KSeF can be reverted to draft',
    });
  });
});
