import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { createInvoiceDraft } from './invoice-draft-creation.service.js';

// ── createInvoiceDraft ─────────────────────────────────────────────────────────

describe('createInvoiceDraft()', () => {
  const buildPrisma = (returnValue: object = {}) => {
    const invoiceCreate = vi.fn(async () => returnValue);
    const prisma = {
      invoice: { create: invoiceCreate }
    } as unknown as PrismaClient;
    return { prisma, invoiceCreate };
  };

  it('calls prisma.invoice.create with calculated totals for a single 23% line', async () => {
    const { prisma, invoiceCreate } = buildPrisma({ id: 'inv-1', lines: [], vatBreakdown: [] });

    await createInvoiceDraft(prisma, {
      companyId: 'company-1',
      environment: 'TEST',
      issueDate: '2025-04-01',
      lines: [
        { position: 1, name: 'Service', quantity: '1', unitNetPrice: '100.00', vatRate: '23' }
      ]
    });

    expect(invoiceCreate).toHaveBeenCalledOnce();
    const callArg = invoiceCreate.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(callArg.data.totalNet).toBe('100.00');
    expect(callArg.data.totalVat).toBe('23.00');
    expect(callArg.data.totalGross).toBe('123.00');
  });

  it('defaults unit to "szt" when line has no unit', async () => {
    const { prisma, invoiceCreate } = buildPrisma({ id: 'inv-1', lines: [], vatBreakdown: [] });

    await createInvoiceDraft(prisma, {
      companyId: 'company-1',
      environment: 'TEST',
      issueDate: '2025-04-01',
      lines: [
        { position: 1, name: 'Service', quantity: '1', unitNetPrice: '10.00', vatRate: '23' }
      ]
    });

    const callArg = invoiceCreate.mock.calls[0]![0] as { data: { lines: { create: Array<{ unit: string }> } } };
    expect(callArg.data.lines.create[0]!.unit).toBe('szt');
  });

  it('defaults paymentMethod to "BANK_TRANSFER"', async () => {
    const { prisma, invoiceCreate } = buildPrisma({ id: 'inv-1', lines: [], vatBreakdown: [] });

    await createInvoiceDraft(prisma, {
      companyId: 'company-1',
      environment: 'TEST',
      issueDate: '2025-04-01',
      lines: [
        { position: 1, name: 'Service', quantity: '1', unitNetPrice: '10.00', vatRate: '23' }
      ]
    });

    const callArg = invoiceCreate.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(callArg.data.paymentMethod).toBe('BANK_TRANSFER');
  });

  it('saves optional fields as null when not provided', async () => {
    const { prisma, invoiceCreate } = buildPrisma({ id: 'inv-1', lines: [], vatBreakdown: [] });

    await createInvoiceDraft(prisma, {
      companyId: 'company-1',
      environment: 'TEST',
      issueDate: '2025-04-01',
      lines: [
        { position: 1, name: 'Service', quantity: '1', unitNetPrice: '10.00', vatRate: '23' }
      ]
    });

    const callArg = invoiceCreate.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(callArg.data.contractorId).toBeNull();
    expect(callArg.data.saleDate).toBeNull();
    expect(callArg.data.paymentDueDate).toBeNull();
    expect(callArg.data.notes).toBeNull();
  });

  it('uses provided unit when specified', async () => {
    const { prisma, invoiceCreate } = buildPrisma({ id: 'inv-1', lines: [], vatBreakdown: [] });

    await createInvoiceDraft(prisma, {
      companyId: 'company-1',
      environment: 'TEST',
      issueDate: '2025-04-01',
      lines: [
        { position: 1, name: 'Service', unit: 'usł.', quantity: '1', unitNetPrice: '10.00', vatRate: '23' }
      ]
    });

    const callArg = invoiceCreate.mock.calls[0]![0] as { data: { lines: { create: Array<{ unit: string }> } } };
    expect(callArg.data.lines.create[0]!.unit).toBe('usł.');
  });

  it('stores the draft in the selected environment', async () => {
    const { prisma, invoiceCreate } = buildPrisma({ id: 'inv-1', lines: [], vatBreakdown: [] });

    await createInvoiceDraft(prisma, {
      companyId: 'company-1',
      environment: 'PRODUCTION',
      issueDate: '2025-04-01',
      lines: [
        { position: 1, name: 'Service', quantity: '1', unitNetPrice: '10.00', vatRate: '23' }
      ]
    });

    const callArg = invoiceCreate.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(callArg.data.environment).toBe('PRODUCTION');
  });
});
