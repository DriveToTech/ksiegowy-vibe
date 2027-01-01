import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { afterEach, describe, expect, it, vi } from 'vitest';

const pollInvoiceStatus = vi.fn();

vi.mock('@ksiegowy/ksef-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createKsefClient: vi.fn(() => ({
    refreshAuthSession: vi.fn(async () => 'access-token'),
    pollInvoiceStatus,
  })),
}));

vi.mock('@ksiegowy/shared-utils', () => ({
  decrypt: vi.fn((value: string) => `decrypted:${value}`),
  encrypt: vi.fn(),
}));

import { retryOfflineQueue } from './ksef-offline-queue.service.js';
import { attachKsefSubmissionReferences, pollKsefSubmissionStatus } from './ksef-submission-status.service.js';

const ACCEPTED_AT = new Date('2026-12-11T10:00:00.000Z');
const SUBMITTED_AT = new Date('2026-12-10T10:00:00.000Z');
const where = { invoiceId_environment: { invoiceId: 'invoice-1', environment: 'TEST' } };

const buildPollScenario = (submission: Record<string, unknown> = {}) => {
  const transactionClient = {
    ksefSubmission: { update: vi.fn(async () => ({})) },
    invoice: { update: vi.fn(async () => ({})) },
    invoiceKsefState: { upsert: vi.fn(async () => ({})) },
  };
  const prisma = Builder<PrismaClient>()
    .ksefSubmission({
      findUnique: vi.fn(async () => ({
        id: 'submission-1',
        environment: 'TEST',
        companyId: 'company-1',
        invoiceId: 'invoice-1',
        submittedAt: SUBMITTED_AT,
        referenceNumber: 'invoice-reference',
        sessionReferenceNumber: 'session-reference',
        invoice: { id: 'invoice-1', companyId: 'company-1', environment: 'TEST', ksefStatus: 'SUBMITTED', ksefReference: null, ksefAcceptedAt: null },
        ...submission,
      })),
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => [{ id: 'submission-1', companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST', referenceNumber: 'invoice-reference', sessionReferenceNumber: 'session-reference' }]),
    } as never)
    .ksefSession({
      findUnique: vi.fn(async () => ({ expiresAt: new Date('2099-01-01T10:00:00.000Z'), tokenEnc: 'enc', tokenIv: 'iv' })),
      update: vi.fn(async () => ({})),
    } as never)
    .invoiceKsefState({ findMany: vi.fn(async () => []) } as never)
    .$transaction(vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback(transactionClient)) as never)
    .build();

  return { prisma, transactionClient };
};

afterEach(() => {
  vi.useRealTimers();
  pollInvoiceStatus.mockReset();
});

describe('pollKsefSubmissionStatus()', () => {
  it('writes ACCEPTED to the submission, invoice and environment state', async () => {
    vi.useFakeTimers({ now: ACCEPTED_AT, toFake: ['Date'] });
    pollInvoiceStatus.mockResolvedValue({ statusCode: 200, ksefReferenceNumber: ' KSEF-1 ' });
    const { prisma, transactionClient } = buildPollScenario();

    const result = await pollKsefSubmissionStatus(prisma, 'submission-1', 'company-1', 'key');

    expect(result).toEqual({ status: 'accepted', ksefReferenceNumber: 'KSEF-1' });
    expect(pollInvoiceStatus).toHaveBeenCalledWith({ accessToken: 'access-token', sessionRef: 'session-reference', invoiceRef: 'invoice-reference' });
    expect(transactionClient.ksefSubmission.update).toHaveBeenCalledWith({ where: { id: 'submission-1' }, data: { status: 'ACCEPTED', ksefReference: 'KSEF-1', acceptedAt: ACCEPTED_AT } });
    expect(transactionClient.invoice.update).toHaveBeenCalledWith({ where: { id: 'invoice-1' }, data: { ksefStatus: 'ACCEPTED', ksefReference: 'KSEF-1', ksefAcceptedAt: ACCEPTED_AT } });
    const state = { status: 'ACCEPTED', ksefReference: 'KSEF-1', acceptedAt: ACCEPTED_AT, lastSubmissionId: 'submission-1' };
    expect(transactionClient.invoiceKsefState.upsert).toHaveBeenCalledWith({ where, create: { invoiceId: 'invoice-1', environment: 'TEST', ...state }, update: state });
  });

  it('stays pending and asks for manual reconciliation when KSeF accepts without a reference', async () => {
    pollInvoiceStatus.mockResolvedValue({ statusCode: 200 });
    const { prisma, transactionClient } = buildPollScenario();

    const result = await pollKsefSubmissionStatus(prisma, 'submission-1', 'company-1', 'key');

    expect(result).toEqual({ status: 'pending' });
    expect(transactionClient.ksefSubmission.update).toHaveBeenCalledWith({
      where: { id: 'submission-1' },
      data: { status: 'SUBMITTED', errorMessage: 'KSeF returned an accepted status without ksefReference; manual reconciliation is required' },
    });
    expect(transactionClient.invoice.update).toHaveBeenCalledWith({ where: { id: 'invoice-1' }, data: { ksefStatus: 'SUBMITTED' } });
    const state = { status: 'SUBMITTED', submittedAt: SUBMITTED_AT, lastSubmissionId: 'submission-1' };
    expect(transactionClient.invoiceKsefState.upsert).toHaveBeenCalledWith({ where, create: { invoiceId: 'invoice-1', environment: 'TEST', ...state }, update: state });
  });

  it('writes REJECTED with the KSeF status code', async () => {
    pollInvoiceStatus.mockResolvedValue({ statusCode: 450 });
    const { prisma, transactionClient } = buildPollScenario();

    await pollKsefSubmissionStatus(prisma, 'submission-1', 'company-1', 'key');

    expect(transactionClient.ksefSubmission.update).toHaveBeenCalledWith({ where: { id: 'submission-1' }, data: { status: 'REJECTED', errorMessage: 'Rejected by KSeF (status 450)' } });
    expect(transactionClient.invoice.update).toHaveBeenCalledWith({ where: { id: 'invoice-1' }, data: { ksefStatus: 'REJECTED' } });
    const state = { status: 'REJECTED', lastSubmissionId: 'submission-1' };
    expect(transactionClient.invoiceKsefState.upsert).toHaveBeenCalledWith({ where, create: { invoiceId: 'invoice-1', environment: 'TEST', ...state }, update: state });
  });

  it('does not expose a submission of another company', async () => {
    const { prisma } = buildPollScenario({ companyId: 'company-2' });

    await expect(pollKsefSubmissionStatus(prisma, 'submission-1', 'company-1', 'key')).rejects.toThrow('Submission submission-1 not found');
    expect(pollInvoiceStatus).not.toHaveBeenCalled();
  });

  it('requires KSeF references before polling', async () => {
    const { prisma } = buildPollScenario({ referenceNumber: null });

    await expect(pollKsefSubmissionStatus(prisma, 'submission-1', 'company-1', 'key')).rejects.toMatchObject({
      name: 'KsefManualReconciliationRequiredError',
      statusCode: 409,
      message: 'Submission submission-1 has no KSeF session and invoice references; provide them through manual reconciliation before polling',
    });
  });
});

describe('attachKsefSubmissionReferences()', () => {
  const buildAttachScenario = (invoiceRows: unknown[], submission: unknown) => {
    const transactionClient = {
      $queryRaw: vi.fn(async () => invoiceRows),
      ksefSubmission: { findFirst: vi.fn(async () => submission), update: vi.fn(async () => ({ id: 'submission-1' })) },
      invoice: { update: vi.fn(async () => ({})) },
      invoiceKsefState: { upsert: vi.fn(async () => ({})) },
    };
    const prisma = Builder<PrismaClient>()
      .$transaction(vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback(transactionClient)) as never)
      .build();

    return { prisma, transactionClient };
  };

  it('stores the trimmed references on the latest ambiguous submission', async () => {
    const { prisma, transactionClient } = buildAttachScenario([{ id: 'invoice-1' }], { id: 'submission-1' });

    const result = await attachKsefSubmissionReferences(prisma, 'invoice-1', 'company-1', 'TEST', ' session-1 ', ' reference-1 ');

    expect(result).toBe('submission-1');
    expect(transactionClient.ksefSubmission.findFirst).toHaveBeenCalledWith({
      where: { invoiceId: 'invoice-1', companyId: 'company-1', environment: 'TEST', status: { in: ['PENDING', 'SUBMITTED', 'ERROR'] }, ksefReference: null },
      orderBy: { attemptNumber: 'desc' },
    });
    expect(transactionClient.ksefSubmission.update).toHaveBeenCalledWith({
      where: { id: 'submission-1' },
      data: { status: 'SUBMITTED', referenceNumber: 'reference-1', sessionReferenceNumber: 'session-1', errorMessage: null },
    });
    expect(transactionClient.invoice.update).toHaveBeenCalledWith({ where: { id: 'invoice-1' }, data: { ksefStatus: 'SUBMITTED' } });
    const state = { status: 'SUBMITTED', lastSubmissionId: 'submission-1' };
    expect(transactionClient.invoiceKsefState.upsert).toHaveBeenCalledWith({ where, create: { invoiceId: 'invoice-1', environment: 'TEST', ...state }, update: state });
  });

  it('rejects an invoice of another company or environment', async () => {
    const { prisma } = buildAttachScenario([], null);

    await expect(attachKsefSubmissionReferences(prisma, 'invoice-1', 'company-1', 'TEST', 'session-1', 'reference-1'))
      .rejects.toThrow('Invoice invoice-1 not found for company company-1');
  });

  it('rejects an invoice without an ambiguous submission', async () => {
    const { prisma } = buildAttachScenario([{ id: 'invoice-1' }], null);

    await expect(attachKsefSubmissionReferences(prisma, 'invoice-1', 'company-1', 'TEST', 'session-1', 'reference-1'))
      .rejects.toMatchObject({ name: 'KsefManualReconciliationRequiredError', message: 'Invoice invoice-1 has no ambiguous KSeF submission to reconcile' });
  });
});

describe('retryOfflineQueue()', () => {
  it('polls a pending submission that has references and logs the reconciled status', async () => {
    pollInvoiceStatus.mockResolvedValue({ statusCode: 100 });
    const { prisma } = buildPollScenario();
    const logger = { info: vi.fn(), error: vi.fn() };

    await retryOfflineQueue(prisma, 'key', logger);

    expect(logger.info).toHaveBeenCalledWith({ submissionId: 'submission-1', invoiceId: 'invoice-1', status: 'pending' }, 'KSeF pending submission reconciled');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs a failed reconciliation poll without resubmitting', async () => {
    pollInvoiceStatus.mockRejectedValue(new Error('unreachable'));
    const { prisma } = buildPollScenario();
    const logger = { info: vi.fn(), error: vi.fn() };

    await retryOfflineQueue(prisma, 'key', logger);

    expect(logger.error).toHaveBeenCalledWith(
      { submissionId: 'submission-1', invoiceId: 'invoice-1', error: 'unreachable' },
      'KSeF pending submission reconciliation failed; it was not resubmitted',
    );
  });
});
