import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import type { FastifyBaseLogger } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { InvoiceKsefLifecycleService } from './invoice-ksef-lifecycle.service.js';

const { submitInvoiceToKsef, attachKsefSubmissionReferences, pollKsefSubmissionStatus } = vi.hoisted(() => ({
  submitInvoiceToKsef: vi.fn(),
  attachKsefSubmissionReferences: vi.fn(),
  pollKsefSubmissionStatus: vi.fn(),
}));

vi.mock('./invoice-ksef-submission.service.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  submitInvoiceToKsef,
}));

vi.mock('./ksef-submission-status.service.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  attachKsefSubmissionReferences,
  pollKsefSubmissionStatus,
}));

const input = { companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST' as const, encryptionKey: 'key' };

describe('InvoiceKsefLifecycleService', () => {
  afterEach(() => vi.resetAllMocks());

  describe('submitInvoice()', () => {
    it('logs an untyped failure and reports a fixed message', async () => {
      const failure = new Error('secret', { cause: 'root' });
      submitInvoiceToKsef.mockRejectedValue(failure);
      const logError = vi.fn();
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1', environment: 'TEST', status: 'ISSUED', invoiceNumber: 'FV/1', ksefStates: [] }) } as never)
        .build();

      const result = new InvoiceKsefLifecycleService(prisma, Builder<FastifyBaseLogger>().error(logError).build()).submitInvoice(input);

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError('KSEF_SUBMISSION_FAILED', 'KSeF submission failed', { cause: failure }));
      expect(logError).toHaveBeenCalledWith({ invoiceId: 'invoice-1', companyId: 'company-1', err: failure, cause: 'root' }, 'KSeF submission failed');
    });
  });

  describe('reconcileSubmission()', () => {
    it('does not poll when the references cannot be attached', async () => {
      const failure = new Error('secret');
      attachKsefSubmissionReferences.mockRejectedValue(failure);
      const logError = vi.fn();

      const result = new InvoiceKsefLifecycleService(Builder<PrismaClient>().build(), Builder<FastifyBaseLogger>().error(logError).build())
        .reconcileSubmission({ ...input, sessionReferenceNumber: 'session-1', referenceNumber: 'reference-1' });

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError('KSEF_RECONCILIATION_FAILED', 'KSeF reconciliation failed', { cause: failure }));
      expect(logError).toHaveBeenCalledWith({ invoiceId: 'invoice-1', companyId: 'company-1', error: failure }, 'Manual KSeF reconciliation failed');
      expect(pollKsefSubmissionStatus).not.toHaveBeenCalled();
    });
  });

  describe('pollLatestSubmission()', () => {
    it('rejects an invoice without a submission', async () => {
      const prisma = Builder<PrismaClient>().ksefSubmission({ findFirst: vi.fn().mockResolvedValue(null) } as never).build();

      const result = new InvoiceKsefLifecycleService(prisma, Builder<FastifyBaseLogger>().build()).pollLatestSubmission(input);

      await expect(result).rejects.toStrictEqual(
        new InvoiceDomainError('KSEF_SUBMISSION_NOT_FOUND', 'No KSeF submission found for this invoice', { isCodeHidden: true }),
      );
      expect(pollKsefSubmissionStatus).not.toHaveBeenCalled();
    });
  });
});
