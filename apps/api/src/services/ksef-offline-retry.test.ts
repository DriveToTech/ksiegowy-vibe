import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refreshAuthSession = vi.fn();
const initAuthSession = vi.fn();
const submitInvoice = vi.fn();

vi.mock('@ksiegowy/ksef-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createKsefClient: vi.fn(() => ({ refreshAuthSession, initAuthSession, submitInvoice })),
}));

vi.mock('@ksiegowy/shared-utils', () => ({
  decrypt: vi.fn((value: string) => `decrypted:${value}`),
  encrypt: vi.fn((value: string) => ({ enc: `encrypted:${value}`, iv: 'generated-iv' })),
}));

import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSubmissionScenario, ISSUED_XML } from './integration/ksef-submission-scenario.js';
import { retryOfflineQueue } from './ksef-offline-queue.service.js';

describe('retryOfflineQueue()', () => {
  let storageDirectory: string;
  let xmlPath: string;
  const logger = { info: vi.fn(), error: vi.fn() };

  beforeEach(async () => {
    refreshAuthSession.mockReset();
    initAuthSession.mockReset();
    submitInvoice.mockReset();
    storageDirectory = await mkdtemp(path.join(tmpdir(), 'ksef-retry-'));
    xmlPath = path.join(storageDirectory, 'invoice.xml');
    await writeFile(xmlPath, ISSUED_XML);
    refreshAuthSession.mockResolvedValue('access-token');
  });

  afterEach(async () => {
    vi.clearAllMocks();
    await rm(storageDirectory, { recursive: true, force: true });
  });

  const queuedState = (invoiceId: string, lastSubmission: { status: string; externalMutationStarted: boolean }) => ({
    environment: 'TEST',
    lastSubmission: { id: `submission-of-${invoiceId}`, errorMessage: null, ...lastSubmission },
    invoice: { id: invoiceId, companyId: 'company-1' },
  });

  it('retries a queued invoice whose last attempt failed before reaching KSeF', async () => {
    const scenario = createSubmissionScenario({
      xmlPath,
      previousState: { status: 'OFFLINE_QUEUED', previousSubmission: { status: 'ERROR', externalMutationStarted: false } },
    });
    const invoiceKsefStateFindMany = vi.fn(async () => [queuedState('invoice-1', { status: 'ERROR', externalMutationStarted: false })]);
    const prisma = Builder<PrismaClient>(scenario.prisma)
      .ksefSubmission({ findMany: vi.fn(async () => []), update: scenario.ksefSubmissionUpdate } as never)
      .invoiceKsefState({ findMany: invoiceKsefStateFindMany } as never)
      .build();
    submitInvoice.mockResolvedValue({ invoiceRef: 'invoice-ref', sessionRef: 'session-ref' });

    await retryOfflineQueue(prisma, 'encryption-key', logger);

    expect(invoiceKsefStateFindMany).toHaveBeenCalledWith({
      where: { status: 'OFFLINE_QUEUED' },
      include: {
        lastSubmission: { select: { id: true, status: true, externalMutationStarted: true, errorMessage: true } },
        invoice: { select: { id: true, companyId: true } },
      },
    });
    expect(submitInvoice).toHaveBeenCalledWith({ accessToken: 'access-token', xml: ISSUED_XML });
    expect(logger.info.mock.calls).toEqual([
      [{ count: 1 }, 'KSeF offline retry: processing queued invoices'],
      [{ invoiceId: 'invoice-1' }, 'KSeF offline retry: submission succeeded'],
    ]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('skips queued invoices whose last attempt is PENDING or may have reached KSeF', async () => {
    const scenario = createSubmissionScenario({ xmlPath });
    const prisma = Builder<PrismaClient>(scenario.prisma)
      .ksefSubmission({ findMany: vi.fn(async () => []), update: scenario.ksefSubmissionUpdate } as never)
      .invoiceKsefState({
        findMany: vi.fn(async () => [
          queuedState('invoice-pending', { status: 'PENDING', externalMutationStarted: false }),
          queuedState('invoice-mutated', { status: 'ERROR', externalMutationStarted: true }),
        ]),
      } as never)
      .build();

    await retryOfflineQueue(prisma, 'encryption-key', logger);

    expect(scenario.fileRecordFindFirst).not.toHaveBeenCalled();
    expect(submitInvoice).not.toHaveBeenCalled();
    expect(logger.error.mock.calls).toEqual([
      [{ invoiceId: 'invoice-pending' }, 'KSeF offline retry: submission has an ambiguous outcome and was not retried'],
      [{ invoiceId: 'invoice-mutated' }, 'KSeF offline retry: submission has an ambiguous outcome and was not retried'],
    ]);
  });

  it('keeps processing the remaining queue after one submission fails', async () => {
    const scenario = createSubmissionScenario({
      xmlPath,
      previousState: { status: 'OFFLINE_QUEUED', previousSubmission: { status: 'ERROR', externalMutationStarted: false } },
    });
    const prisma = Builder<PrismaClient>(scenario.prisma)
      .ksefSubmission({ findMany: vi.fn(async () => []), update: scenario.ksefSubmissionUpdate } as never)
      .invoiceKsefState({
        findMany: vi.fn(async () => [
          queuedState('invoice-1', { status: 'ERROR', externalMutationStarted: false }),
          queuedState('invoice-2', { status: 'ERROR', externalMutationStarted: false }),
        ]),
      } as never)
      .build();
    const ksefFailure = new Error('KSeF responded 500');
    submitInvoice
      .mockRejectedValueOnce(ksefFailure)
      .mockResolvedValueOnce({ invoiceRef: 'invoice-ref', sessionRef: 'session-ref' });

    await retryOfflineQueue(prisma, 'encryption-key', logger);

    expect(submitInvoice).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith({ invoiceId: 'invoice-1', err: ksefFailure }, 'KSeF offline retry: submission failed');
    expect(logger.info).toHaveBeenCalledWith({ invoiceId: 'invoice-2' }, 'KSeF offline retry: submission succeeded');
  });

  it('flags PENDING submissions without persisted references for manual reconciliation instead of resubmitting', async () => {
    const ksefSubmissionUpdate = vi.fn(async () => ({}));
    const prisma = Builder<PrismaClient>()
      .ksefSubmission({
        findMany: vi.fn(async () => [
          { id: 'submission-1', companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST', referenceNumber: null, sessionReferenceNumber: null },
        ]),
        update: ksefSubmissionUpdate,
      } as never)
      .invoiceKsefState({ findMany: vi.fn(async () => []) } as never)
      .build();

    await retryOfflineQueue(prisma, 'encryption-key', logger);

    expect(ksefSubmissionUpdate).toHaveBeenCalledWith({
      where: { id: 'submission-1' },
      data: { errorMessage: 'Manual reconciliation required: KSeF references were not persisted before the process stopped' },
    });
    expect(logger.error).toHaveBeenCalledWith(
      { submissionId: 'submission-1', invoiceId: 'invoice-1' },
      'KSeF pending submission requires manual reconciliation; it was not resubmitted',
    );
    expect(submitInvoice).not.toHaveBeenCalled();
  });
});
