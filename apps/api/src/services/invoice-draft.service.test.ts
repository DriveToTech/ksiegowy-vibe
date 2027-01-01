import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { InvoiceDraftService } from './invoice-draft.service.js';

const input = { companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST' as const };
const content = {
  issueDate: '2026-05-01',
  lines: [{ position: 1, name: 'Service', quantity: '1', unitNetPrice: '-1', vatRate: '23' }],
};

describe('InvoiceDraftService', () => {
  describe('createDraft()', () => {
    it('rejects a contractor of another company before creating anything', async () => {
      const prisma = Builder<PrismaClient>()
        .contractor({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-2' }) } as never)
        .build();

      const result = new InvoiceDraftService(prisma, Builder<FastifyBaseLogger>().build())
        .createDraft({ companyId: 'company-1', environment: 'TEST', content: { ...content, contractorId: 'contractor-1' } });

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError('CONTRACTOR_NOT_FOUND', 'Contractor not found', { isCodeHidden: true }));
    });
  });

  describe('updateDraft()', () => {
    it('rejects a negative unit price outside KOR drafts without writing', async () => {
      const transaction = vi.fn();
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1', environment: 'TEST', status: 'DRAFT', invoiceType: 'VAT' }) } as never)
        .$transaction(transaction as never)
        .build();

      const result = new InvoiceDraftService(prisma, Builder<FastifyBaseLogger>().build()).updateDraft({ ...input, content });

      await expect(result).rejects.toStrictEqual(
        new InvoiceDomainError('DRAFT_NEGATIVE_UNIT_PRICE', 'Negative unitNetPrice is only supported for KOR drafts', { isCodeHidden: true }),
      );
      expect(transaction).not.toHaveBeenCalled();
    });
  });

  describe('revertToDraft()', () => {
    it('keeps the files of an invoice that is not ISSUED', async () => {
      const deleteMany = vi.fn();
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1', environment: 'TEST', status: 'DRAFT' }) } as never)
        .fileRecord({ deleteMany } as never)
        .build();

      const result = new InvoiceDraftService(prisma, Builder<FastifyBaseLogger>().build()).revertToDraft(input);

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError(
        'INVOICE_NOT_REVERTIBLE',
        'Only ISSUED invoices that have not been sent to KSeF can be reverted to draft',
        { isCodeHidden: true },
      ));
      expect(deleteMany).not.toHaveBeenCalled();
    });
  });
});
