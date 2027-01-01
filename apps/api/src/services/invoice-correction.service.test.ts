import { Prisma, type PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import {
  getCorrectionAmountPrefix,
  InvoiceCorrectionService,
  mapCorrectionModeToDatabase,
  normalizeCorrectionRequest,
  requireAcceptedKsefReference,
} from './invoice-correction.service.js';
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
      const logger = Builder<FastifyBaseLogger>().info(vi.fn()).build();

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

      const logger = Builder<FastifyBaseLogger>().info(vi.fn()).build();

      const result = await new InvoiceCorrectionService(prisma, logger).createCorrection(input);

      expect(result).toEqual({ correction: { id: 'correction-1' }, wasAlreadyCreated: true });
    });

    it('rejects an invoice not accepted by KSeF without writing', async () => {
      const transaction = vi.fn();
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ ...original, ksefStates: [] }) } as never)
        .$transaction(transaction as never)
        .build();

      const logger = Builder<FastifyBaseLogger>().info(vi.fn()).build();

      const result = new InvoiceCorrectionService(prisma, logger).createCorrection(input);

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError(
        'INVOICE_NOT_ACCEPTED_BY_KSEF',
        'Only invoices accepted by KSeF can be corrected (current KSeF status: NOT_SENT)',
        { isCodeHidden: true },
      ));
      expect(transaction).not.toHaveBeenCalled();
    });

    it('returns the draft found inside the transaction without creating another', async () => {
      const create = vi.fn();
      const transactionClient = {
        invoice: { findUnique: vi.fn().mockResolvedValue({ id: 'correction-1' }), create },
        $queryRaw: vi.fn(),
      };
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue(original) } as never)
        .$transaction(vi.fn((callback: (client: unknown) => unknown) => callback(transactionClient)) as never)
        .build();
      const logger = Builder<FastifyBaseLogger>().info(vi.fn()).build();

      const result = await new InvoiceCorrectionService(prisma, logger).createCorrection(input);

      expect(result).toEqual({ correction: { id: 'correction-1' }, wasAlreadyCreated: true });
      expect(create).not.toHaveBeenCalled();
      expect(logger.info).toHaveBeenCalledWith(
        { correctionId: 'correction-1', originalId: 'invoice-1', companyId: 'company-1', correctionWasAlreadyCreated: true },
        'KOR correction invoice already existed',
      );
    });

    it('rejects when the original cannot be locked', async () => {
      const create = vi.fn();
      const transactionClient = {
        invoice: { findUnique: vi.fn().mockResolvedValue(null), create },
        $queryRaw: vi.fn().mockResolvedValue([]),
      };
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue(original) } as never)
        .$transaction(vi.fn((callback: (client: unknown) => unknown) => callback(transactionClient)) as never)
        .build();
      const logger = Builder<FastifyBaseLogger>().info(vi.fn()).build();

      const result = new InvoiceCorrectionService(prisma, logger).createCorrection(input);

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError('INVOICE_NOT_FOUND', 'Invoice not found', { isCodeHidden: true }));
      expect(create).not.toHaveBeenCalled();
    });

    it.each([
      ['a missing invoice', null],
      ['another company', { ...original, companyId: 'company-2' }],
      ['another environment', { ...original, environment: 'PRODUCTION' }],
    ])('rejects %s without writing', async (_label, invoice) => {
      const transaction = vi.fn();
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue(invoice) } as never)
        .$transaction(transaction as never)
        .build();
      const logger = Builder<FastifyBaseLogger>().info(vi.fn()).build();

      const result = new InvoiceCorrectionService(prisma, logger).createCorrection(input);

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError('INVOICE_NOT_FOUND', 'Invoice not found', { isCodeHidden: true }));
      expect(transaction).not.toHaveBeenCalled();
    });

    it('rethrows an error other than a unique violation unchanged', async () => {
      const failure = Object.assign(new Error('connection lost'), { code: 'P1017' });
      const findUnique = vi.fn().mockResolvedValue(original);
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique } as never)
        .$transaction(vi.fn().mockRejectedValue(failure) as never)
        .build();
      const logger = Builder<FastifyBaseLogger>().info(vi.fn()).build();

      const result = new InvoiceCorrectionService(prisma, logger).createCorrection(input);

      await expect(result).rejects.toBe(failure);
      expect(findUnique).toHaveBeenCalledOnce();
    });

    it.each([
      [
        'a formal correction without number or reason',
        { correctionMode: 'formal' as const },
        'CORRECTION_INPUT_INVALID' as const,
        'Formal correction requires correctedInvoiceNumber or reason',
      ],
      [
        'an unchanged corrected number',
        { correctionMode: 'formal' as const, correctedInvoiceNumber: 'FV/1/2026' },
        'CORRECTION_NUMBER_MUST_DIFFER' as const,
        'Corrected invoice number must differ from the original invoice number',
      ],
    ])('rejects %s without writing', async (_label, request, code, message) => {
      const transaction = vi.fn();
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue(original) } as never)
        .$transaction(transaction as never)
        .build();
      const logger = Builder<FastifyBaseLogger>().info(vi.fn()).build();

      const result = new InvoiceCorrectionService(prisma, logger).createCorrection({ ...input, request });

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError(code, message));
      expect(transaction).not.toHaveBeenCalled();
    });
  });
});

describe('requireAcceptedKsefReference()', () => {
  it('rejects ACCEPTED state without a non-empty KSeF reference', () => {
    expect(() => requireAcceptedKsefReference({ status: 'ACCEPTED', ksefReference: null }))
      .toThrow(expect.objectContaining({ code: 'KSEF_REFERENCE_NOT_ACCEPTED', message: 'Accepted invoice is missing its KSeF reference' }));
    expect(() => requireAcceptedKsefReference({ status: 'ACCEPTED', ksefReference: '  ' }))
      .toThrow('Accepted invoice is missing its KSeF reference');
  });

  it('returns the KSeF reference for a valid ACCEPTED state', () => {
    expect(requireAcceptedKsefReference({ status: 'ACCEPTED', ksefReference: 'KSEF-123' }))
      .toBe('KSEF-123');
  });
});

describe('normalizeCorrectionRequest()', () => {
  it('defaults to cancellation mode and negates values', () => {
    const result = normalizeCorrectionRequest({}, 'FV 1/4/2026');

    expect(result).toEqual({
      correctionMode: 'CANCELLATION',
      correctedInvoiceNumber: null,
      correctionReason: null,
      amountPrefix: '-',
    });
  });

  it('requires corrected invoice number or reason for formal corrections', () => {
    expect(() => normalizeCorrectionRequest({ correctionMode: 'formal' }, 'FV 1/4/2026')).toThrow(
      expect.objectContaining({ code: 'CORRECTION_INPUT_INVALID', message: 'Formal correction requires correctedInvoiceNumber or reason' }),
    );
  });

  it('rejects unchanged corrected invoice number in formal mode', () => {
    expect(() => normalizeCorrectionRequest(
      { correctionMode: 'formal', correctedInvoiceNumber: 'FV 1/4/2026' },
      'FV 1/4/2026',
    )).toThrow(expect.objectContaining({
      code: 'CORRECTION_NUMBER_MUST_DIFFER',
      message: 'Corrected invoice number must differ from the original invoice number',
    }));
  });

  it('rejects corrected invoice number in cancellation mode', () => {
    expect(() => normalizeCorrectionRequest(
      { correctionMode: 'cancellation', correctedInvoiceNumber: 'FV 2/4/2026' },
      'FV 1/4/2026',
    )).toThrow('correctedInvoiceNumber is only supported for formal corrections');
  });

  it('builds formal correction reason with corrected invoice number', () => {
    const result = normalizeCorrectionRequest(
      {
        correctionMode: 'formal',
        correctedInvoiceNumber: 'FV 2/4/2026',
        reason: 'Zmiana numeracji',
      },
      'FV 1/4/2026',
    );

    expect(result).toEqual({
      correctionMode: 'FORMAL',
      correctedInvoiceNumber: 'FV 2/4/2026',
      correctionReason: 'Korekta numeru faktury: bylo FV 1/4/2026, powinno byc FV 2/4/2026. Zmiana numeracji',
      amountPrefix: '',
    });
  });
});

describe('correction mode helpers', () => {
  it('maps correction modes to database values', () => {
    expect(mapCorrectionModeToDatabase(undefined)).toBe('CANCELLATION');
    expect(mapCorrectionModeToDatabase('cancellation')).toBe('CANCELLATION');
    expect(mapCorrectionModeToDatabase('formal')).toBe('FORMAL');
  });

  it('returns amount prefix per correction mode', () => {
    expect(getCorrectionAmountPrefix('CANCELLATION')).toBe('-');
    expect(getCorrectionAmountPrefix('FORMAL')).toBe('');
  });
});
