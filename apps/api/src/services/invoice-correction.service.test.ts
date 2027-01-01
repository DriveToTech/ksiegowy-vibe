import { Prisma, type PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { InvoiceCorrectionService } from './invoice-correction.service.js';
import { buildInvoiceDetailInclude } from './invoice-detail-query.js';

const input = { companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST' as const, request: {} };

const original = {
  id: 'invoice-1',
  companyId: 'company-1',
  environment: 'TEST',
  contractorId: 'contractor-1',
  invoiceNumber: 'FV/1/2026',
  paymentMethod: 'BANK_TRANSFER',
  currency: 'PLN',
  sellerName: 'Seller',
  sellerNip: '1234567890',
  sellerAddress1: 'Seller street 1',
  sellerAddress2: '00-001 Warsaw',
  buyerName: 'Buyer',
  buyerNip: '0987654321',
  buyerAddress1: 'Buyer street 2',
  buyerAddress2: '00-002 Warsaw',
  buyerCountry: 'PL',
  totalNet: new Prisma.Decimal('100'),
  totalVat: new Prisma.Decimal('23'),
  totalGross: new Prisma.Decimal('123'),
  lines: [{
    position: 1,
    name: 'Service',
    unit: null,
    quantity: new Prisma.Decimal('1'),
    unitNetPrice: new Prisma.Decimal('100'),
    vatRate: '23',
    netValue: new Prisma.Decimal('100'),
    vatValue: new Prisma.Decimal('23'),
    grossValue: new Prisma.Decimal('123'),
  }],
  vatBreakdown: [{ vatRate: '23', netAmount: new Prisma.Decimal('100'), vatAmount: new Prisma.Decimal('23') }],
  ksefStates: [{ status: 'ACCEPTED', ksefReference: 'KSEF-1' }],
};

const createLogger = () => Builder<FastifyBaseLogger>().info(vi.fn()).build();

describe('InvoiceCorrectionService', () => {
  describe('createCorrection()', () => {
    it('creates a cancellation draft with negated amounts', async () => {
      const create = vi.fn().mockResolvedValue({ id: 'correction-1' });
      const transactionClient = {
        invoice: { findUnique: vi.fn().mockResolvedValue(null), create },
        $queryRaw: vi.fn().mockResolvedValue([{ id: 'invoice-1' }]),
      };
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue(original) } as never)
        .$transaction(vi.fn((callback: (client: unknown) => unknown) => callback(transactionClient)) as never)
        .build();
      const logger = createLogger();

      const result = await new InvoiceCorrectionService(prisma, logger).createCorrection(input);

      expect(result).toEqual({ correction: { id: 'correction-1' }, wasAlreadyCreated: false });
      expect(create).toHaveBeenCalledWith({
        data: {
          companyId: 'company-1',
          environment: 'TEST',
          contractorId: 'contractor-1',
          invoiceType: 'KOR',
          issueDate: expect.any(Date),
          paymentMethod: 'BANK_TRANSFER',
          currency: 'PLN',
          correctedInvoiceId: 'invoice-1',
          correctedKsefRef: 'KSEF-1',
          correctionRequestHash: expect.stringMatching(/^[0-9a-f]{64}$/),
          correctedInvoiceNumber: null,
          correctionMode: 'CANCELLATION',
          correctionReason: null,
          correctionImpactType: null,
          sellerName: 'Seller',
          sellerNip: '1234567890',
          sellerAddress1: 'Seller street 1',
          sellerAddress2: '00-001 Warsaw',
          buyerName: 'Buyer',
          buyerNip: '0987654321',
          buyerAddress1: 'Buyer street 2',
          buyerAddress2: '00-002 Warsaw',
          buyerCountry: 'PL',
          totalNet: '-100',
          totalVat: '-23',
          totalGross: '-123',
          notes: 'Korekta faktury FV/1/2026',
          lines: { create: [{
            position: 1,
            name: 'Service',
            unit: 'szt',
            quantity: '1',
            unitNetPrice: '-100',
            vatRate: '23',
            netValue: '-100',
            vatValue: '-23',
            grossValue: '-123',
          }] },
          vatBreakdown: { create: [{ vatRate: '23', netAmount: '-100', vatAmount: '-23' }] },
        },
        include: buildInvoiceDetailInclude('TEST'),
      });
      expect(logger.info).toHaveBeenCalledWith(
        { correctionId: 'correction-1', originalId: 'invoice-1', companyId: 'company-1', correctionWasAlreadyCreated: false },
        'KOR correction invoice created',
      );
    });

    it('returns the existing draft after losing a unique-hash race', async () => {
      const findUnique = vi.fn().mockResolvedValueOnce(original).mockResolvedValueOnce({ id: 'correction-1' });
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique } as never)
        .$transaction(vi.fn().mockRejectedValue({ code: 'P2002' }) as never)
        .build();

      const result = await new InvoiceCorrectionService(prisma, createLogger()).createCorrection(input);

      expect(result).toEqual({ correction: { id: 'correction-1' }, wasAlreadyCreated: true });
    });

    it('rejects an invoice not accepted by KSeF without writing', async () => {
      const transaction = vi.fn();
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ ...original, ksefStates: [] }) } as never)
        .$transaction(transaction as never)
        .build();

      const result = new InvoiceCorrectionService(prisma, createLogger()).createCorrection(input);

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError(
        'INVOICE_NOT_ACCEPTED_BY_KSEF',
        'Only invoices accepted by KSeF can be corrected (current KSeF status: NOT_SENT)',
        { isCodeHidden: true },
      ));
      expect(transaction).not.toHaveBeenCalled();
    });
  });
});
