import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { InvoicePaymentService } from './invoice-payment.service.js';

describe('InvoicePaymentService', () => {
  describe('recordPayment()', () => {
    it('rejects a cancelled invoice without writing', async () => {
      const update = vi.fn();
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1', environment: 'TEST', status: 'CANCELLED' }), update } as never)
        .build();

      const result = new InvoicePaymentService(prisma, Builder<FastifyBaseLogger>().build())
        .recordPayment({ companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST', amount: '1' });

      await expect(result).rejects.toStrictEqual(
        new InvoiceDomainError('INVOICE_NOT_ISSUED', 'Cannot record payment for invoice with status CANCELLED', { isCodeHidden: true }),
      );
      expect(update).not.toHaveBeenCalled();
    });
  });
});
