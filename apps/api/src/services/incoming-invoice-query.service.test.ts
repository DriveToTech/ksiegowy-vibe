import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { IncomingInvoiceQueryService } from './incoming-invoice-query.service.js';

const buildService = (invoice: object | null) =>
  new IncomingInvoiceQueryService({ incomingInvoice: { findUnique: vi.fn(async () => invoice) } } as unknown as PrismaClient);

const request = { companyId: 'company-1', invoiceId: 'incoming-1', environment: 'TEST' } as const;

describe('IncomingInvoiceQueryService', () => {
  describe('getInvoice()', () => {
    it('throws for a missing invoice', async () => {
      await expect(buildService(null).getInvoice(request)).rejects.toMatchObject({ code: 'INCOMING_INVOICE_NOT_FOUND' });
    });
  });

  describe('findOcrStatus()', () => {
    it('returns null for an invoice of another company', async () => {
      await expect(buildService({ companyId: 'company-2', environment: 'TEST' }).findOcrStatus(request)).resolves.toBeNull();
    });
  });
});
