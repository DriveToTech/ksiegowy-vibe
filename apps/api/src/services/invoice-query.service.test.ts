import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { InvoiceQueryService } from './invoice-query.service.js';

describe('InvoiceQueryService', () => {
  describe('listInvoices()', () => {
    it('returns the requested page with the gross sum of the filtered set', async () => {
      const findMany = vi.fn().mockResolvedValue([]);
      const prisma = Builder<PrismaClient>()
        .invoice({
          count: vi.fn().mockResolvedValue(11),
          aggregate: vi.fn().mockResolvedValue({ _sum: { totalGross: { toFixed: () => '99.00' } } }),
          findMany,
        } as never)
        .build();

      const result = await new InvoiceQueryService(prisma)
        .listInvoices({ companyId: 'company-1', environment: 'TEST', filters: { status: 'ISSUED', page: 2, limit: 10 } });

      expect(result).toEqual({ invoices: [], total: 11, page: 2, limit: 10, totalGross: '99.00' });
      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { companyId: 'company-1', environment: 'TEST', status: 'ISSUED', AND: [{}] },
        skip: 10,
        take: 10,
      }));
    });

    it('propagates a database failure', async () => {
      const prisma = Builder<PrismaClient>()
        .invoice({ count: vi.fn().mockRejectedValue(new Error('down')), aggregate: vi.fn(), findMany: vi.fn() } as never)
        .build();

      const result = new InvoiceQueryService(prisma).listInvoices({ companyId: 'company-1', environment: 'TEST', filters: {} });

      await expect(result).rejects.toThrow('down');
    });
  });

  describe('getInvoice()', () => {
    it('rejects an invoice of another environment', async () => {
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1', environment: 'PRODUCTION' }) } as never)
        .build();

      const result = new InvoiceQueryService(prisma).getInvoice({ companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST' });

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError('INVOICE_NOT_FOUND', 'Invoice not found', { isCodeHidden: true }));
    });
  });
});
