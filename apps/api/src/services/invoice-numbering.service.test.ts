import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { assignNextInvoiceNumber } from './invoice-numbering.service.js';

// ── assignNextInvoiceNumber ────────────────────────────────────────────────────

describe('assignNextInvoiceNumber()', () => {
  const buildPrismaWithSeq = (existingSeq: Record<string, number>) => {
    const companyUpdate = vi.fn(async () => ({}));

    const prisma = {
      $transaction: vi.fn(async (callback: (tx: unknown) => Promise<string>) => {
        const tx = {
          $queryRaw: vi.fn(async () => [{ invoice_seq: existingSeq }]),
          company: { update: companyUpdate }
        };
        return callback(tx);
      })
    } as unknown as PrismaClient;

    return { prisma, companyUpdate };
  };

  it('returns "FV 1/month/year" for the first invoice in a new period', async () => {
    const { prisma, companyUpdate } = buildPrismaWithSeq({});

    const result = await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1', new Date('2025-04-15')));

    expect(result).toBe('FV 1/4/2025');
    expect(companyUpdate).toHaveBeenCalledWith({
      where: { id: 'company-1' },
      data: { invoiceSeq: { '2025-4': 1 } }
    });
  });

  it('increments seq for a second invoice in the same period', async () => {
    const { prisma } = buildPrismaWithSeq({ '2025-4': 1 });

    const result = await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1', new Date('2025-04-20')));

    expect(result).toBe('FV 2/4/2025');
  });

  it('starts seq at 1 for a new period without affecting other periods', async () => {
    const { prisma, companyUpdate } = buildPrismaWithSeq({ '2025-3': 5 });

    const result = await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1', new Date('2025-04-01')));

    expect(result).toBe('FV 1/4/2025');
    expect(companyUpdate).toHaveBeenCalledWith({
      where: { id: 'company-1' },
      data: { invoiceSeq: { '2025-3': 5, '2025-4': 1 } }
    });
  });

  it('formats month without leading zero (January → 1, not 01)', async () => {
    const { prisma } = buildPrismaWithSeq({});

    const result = await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1', new Date('2025-01-10')));

    expect(result).toBe('FV 1/1/2025');
  });

  it('throws when company is not found', async () => {
    const prisma = {
      $transaction: vi.fn(async (callback: (tx: unknown) => Promise<string>) => {
        const tx = {
          $queryRaw: vi.fn(async () => []),
          company: { update: vi.fn() }
        };
        return callback(tx);
      })
    } as unknown as PrismaClient;

    await expect(
      prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'nonexistent', new Date('2025-04-01')))
    ).rejects.toThrow(expect.objectContaining({ code: 'COMPANY_NOT_FOUND', message: 'Company nonexistent not found' }));
  });

  it('uses custom pattern to format the invoice number', async () => {
    const { prisma } = buildPrismaWithSeq({});

    const result = await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1',
      new Date('2025-04-15'),
      'VAT',
      'FV/{YEAR}/{MONTH_PAD}/{SEQ}'));

    expect(result).toBe('FV/2025/04/1');
  });

  it('uses yearly period key when pattern contains only {YEAR}', async () => {
    const { prisma, companyUpdate } = buildPrismaWithSeq({ '2025': 3 });

    const result = await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1',
      new Date('2025-04-15'),
      'VAT',
      'FV/{YEAR}/{SEQ}'));

    expect(result).toBe('FV/2025/4');
    expect(companyUpdate).toHaveBeenCalledWith({
      where: { id: 'company-1' },
      data: { invoiceSeq: { '2025': 4 } }
    });
  });

  it('uses daily period key when pattern contains {DAY_PAD}', async () => {
    const { prisma, companyUpdate } = buildPrismaWithSeq({});

    await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1',
      new Date('2025-04-15'),
      'VAT',
      'FV/{YEAR}/{MONTH_PAD}/{DAY_PAD}/{SEQ}'));

    expect(companyUpdate).toHaveBeenCalledWith({
      where: { id: 'company-1' },
      data: { invoiceSeq: { '2025-4-15': 1 } }
    });
  });

  it('substitutes {CONTRACTOR_NIP} and uses per-contractor period key', async () => {
    const { prisma, companyUpdate } = buildPrismaWithSeq({ '2025-4-9876543210': 2 });

    const result = await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1',
      new Date('2025-04-15'),
      'VAT',
      '{CONTRACTOR_NIP}/{YEAR}/{MONTH_PAD}/{SEQ}',
      '9876543210'));

    expect(result).toBe('9876543210/2025/04/3');
    expect(companyUpdate).toHaveBeenCalledWith({
      where: { id: 'company-1' },
      data: { invoiceSeq: { '2025-4-9876543210': 3 } }
    });
  });

  it('two contractors with {CONTRACTOR_NIP} pattern each get their own counter starting at 1', async () => {
    const { prisma: prismaA, companyUpdate: updateA } = buildPrismaWithSeq({});
    const resultA = await prismaA.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1', new Date('2025-04-15'), 'VAT',
      '{CONTRACTOR_NIP}/{YEAR}/{MONTH_PAD}/{SEQ}', '1111111111'));
    expect(resultA).toBe('1111111111/2025/04/1');
    expect(updateA).toHaveBeenCalledWith({
      where: { id: 'company-1' },
      data: { invoiceSeq: { '2025-4-1111111111': 1 } }
    });

    const { prisma: prismaB, companyUpdate: updateB } = buildPrismaWithSeq({});
    const resultB = await prismaB.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1', new Date('2025-04-15'), 'VAT',
      '{CONTRACTOR_NIP}/{YEAR}/{MONTH_PAD}/{SEQ}', '2222222222'));
    expect(resultB).toBe('2222222222/2025/04/1');
    expect(updateB).toHaveBeenCalledWith({
      where: { id: 'company-1' },
      data: { invoiceSeq: { '2025-4-2222222222': 1 } }
    });
  });

  it('falls back to default format when pattern is null', async () => {
    const { prisma } = buildPrismaWithSeq({});

    const result = await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1',
      new Date('2025-04-15'),
      'VAT',
      null));

    expect(result).toBe('FV 1/4/2025');
  });

  it('KOR invoice uses separate counter with KOR- prefix on period key', async () => {
    const { prisma, companyUpdate } = buildPrismaWithSeq({ '2025-4': 5 });

    const result = await prisma.$transaction((transactionClient) => assignNextInvoiceNumber(transactionClient, 'company-1',
      new Date('2025-04-15'),
      'KOR',
      null));

    expect(result).toBe('KOR 1/4/2025');
    expect(companyUpdate).toHaveBeenCalledWith({
      where: { id: 'company-1' },
      data: { invoiceSeq: { '2025-4': 5, 'KOR-2025-4': 1 } }
    });
  });
});
