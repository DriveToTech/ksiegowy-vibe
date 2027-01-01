import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { IncomingInvoiceReviewService } from './incoming-invoice-review.service.js';

const buildService = (status: string, contractor: object | null = null) => {
  const update = vi.fn();
  const service = new IncomingInvoiceReviewService({
    incomingInvoice: { findUnique: vi.fn(async () => ({ companyId: 'company-1', environment: 'TEST', status })), update },
    contractor: { findUnique: vi.fn(async () => contractor) },
  } as unknown as PrismaClient);

  return { service, update };
};

const request = { companyId: 'company-1', invoiceId: 'incoming-1', environment: 'TEST' } as const;

describe('IncomingInvoiceReviewService', () => {
  describe('confirmInvoice()', () => {
    it.each([
      ['REJECTED', {}, 'INCOMING_INVOICE_NOT_CONFIRMABLE'],
      ['OCR_DONE', { contractorId: 'missing' }, 'CONTRACTOR_NOT_FOUND'],
    ])('does not update a %s invoice with %o', async (status, confirmation, code) => {
      const { service, update } = buildService(status);

      await expect(service.confirmInvoice({ ...request, confirmation })).rejects.toMatchObject({ code });
      expect(update).not.toHaveBeenCalled();
    });
  });

  describe('rejectInvoice()', () => {
    it('does not reject a confirmed invoice', async () => {
      const { service, update } = buildService('CONFIRMED');

      await expect(service.rejectInvoice(request)).rejects.toMatchObject({ code: 'INCOMING_INVOICE_ALREADY_CONFIRMED' });
      expect(update).not.toHaveBeenCalled();
    });
  });
});
