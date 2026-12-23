import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refreshAuthSession = vi.fn();
const initAuthSession = vi.fn();
const submitInvoice = vi.fn();

vi.mock('@ksiegowy/ksef-client', () => ({
  createKsefClient: vi.fn(() => ({ refreshAuthSession, initAuthSession, submitInvoice })),
}));

vi.mock('@ksiegowy/shared-utils', () => ({
  decrypt: vi.fn((value: string) => `decrypted:${value}`),
  encrypt: vi.fn((value: string) => ({ enc: `encrypted:${value}`, iv: 'generated-iv' })),
}));

import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import crypto from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { KsefSubmissionConflictError, retryOfflineQueue, submitInvoiceToKsef } from './ksef.service.js';

const SUBMITTED_AT = new Date('2026-12-10T10:00:00.000Z');
const ISSUED_XML = '<Faktura>issued</Faktura>';

interface SubmissionScenarioInput {
  readonly xmlPath: string;
  /** Existing InvoiceKsefState row and the submission it points to, when the invoice was submitted before. */
  /** Legacy Invoice.ksefStatus read under the lock; only consulted when no InvoiceKsefState row exists. */
  readonly legacyKsefStatus?: string;
  readonly previousState?: { status: string; previousSubmission: { status: string; externalMutationStarted: boolean } };
}

/** Prisma double for one invoice with a stored XML, a live KSeF session and a transaction that shares one client. */
const createSubmissionScenario = (input: SubmissionScenarioInput) => {
  const transactionClient = {
    $queryRaw: vi.fn(async () => [{ id: 'invoice-1', ksef_status: input.legacyKsefStatus ?? 'NOT_SENT' }]),
    invoiceKsefState: {
      findUnique: vi.fn(async () => input.previousState
        ? { status: input.previousState.status, lastSubmissionId: 'submission-0' }
        : null),
      upsert: vi.fn(async () => ({})),
    },
    ksefSubmission: {
      findUnique: vi.fn(async () => input.previousState?.previousSubmission ?? null),
      count: vi.fn(async () => (input.previousState ? 1 : 0)),
      create: vi.fn(async () => ({ id: 'submission-1', submittedAt: SUBMITTED_AT })),
      update: vi.fn(async () => ({ id: 'submission-1', submittedAt: SUBMITTED_AT })),
    },
    invoice: { update: vi.fn(async () => ({})) },
  };
  const ksefSubmissionUpdate = vi.fn(async () => ({}));
  const invoiceUpdate = vi.fn(async () => ({}));
  const ksefSessionUpsert = vi.fn(async () => ({}));
  const fileRecordFindFirst = vi.fn(async () => ({
    path: input.xmlPath,
    checksum: crypto.createHash('sha256').update(ISSUED_XML).digest('hex'),
    sizeBytes: Buffer.byteLength(ISSUED_XML),
  }));
  const prisma = Builder<PrismaClient>()
    .fileRecord({ findFirst: fileRecordFindFirst } as never)
    .company({
      findUnique: vi.fn(async () => ({
        nip: '8990001122',
        ksefEnv: 'TEST',
        ksefTokenEnc: 'token-enc',
        ksefTokenIv: 'token-iv',
        ksefCredentials: [],
      })),
    } as never)
    .ksefSession({
      findUnique: vi.fn(async () => ({
        tokenEnc: 'session-enc',
        tokenIv: 'session-iv',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })),
      update: vi.fn(async () => ({})),
      upsert: ksefSessionUpsert,
    } as never)
    .ksefSubmission({ update: ksefSubmissionUpdate } as never)
    .invoice({ update: invoiceUpdate } as never)
    .$transaction(vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback(transactionClient)) as never)
    .build();

  return { prisma, transactionClient, ksefSubmissionUpdate, invoiceUpdate, ksefSessionUpsert, fileRecordFindFirst };
};

describe('submitInvoiceToKsef()', () => {
  let storageDirectory: string;
  let xmlPath: string;

  beforeEach(async () => {
    refreshAuthSession.mockReset();
    initAuthSession.mockReset();
    submitInvoice.mockReset();
    storageDirectory = await mkdtemp(path.join(tmpdir(), 'ksef-submission-'));
    xmlPath = path.join(storageDirectory, 'invoice.xml');
    await writeFile(xmlPath, ISSUED_XML);
    refreshAuthSession.mockResolvedValue('access-token');
    initAuthSession.mockResolvedValue({
      accessToken: 'fresh-access-token',
      refreshToken: 'fresh-refresh-token',
      refreshTokenValidUntil: '2026-12-31T00:00:00.000Z',
    });
  });

  afterEach(async () => {
    vi.clearAllMocks();
    await rm(storageDirectory, { recursive: true, force: true });
  });

  describe('outcome of a successful KSeF call', () => {
    it('marks the submission and invoice ACCEPTED in both the legacy columns and InvoiceKsefState when KSeF returns the reference at once', async () => {
      const scenario = createSubmissionScenario({ xmlPath });
      submitInvoice.mockResolvedValue({ invoiceRef: 'invoice-ref', sessionRef: 'session-ref', ksefReferenceNumber: ' 1234-KSEF ' });

      const result = await submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST');

      expect(result).toEqual({
        referenceNumber: 'invoice-ref',
        sessionReferenceNumber: 'session-ref',
        submissionId: 'submission-1',
        ksefReference: '1234-KSEF',
      });
      expect(scenario.transactionClient.ksefSubmission.update).toHaveBeenLastCalledWith({
        where: { id: 'submission-1' },
        data: { status: 'ACCEPTED', ksefReference: '1234-KSEF', acceptedAt: expect.any(Date) },
      });
      expect(scenario.transactionClient.invoice.update).toHaveBeenCalledWith({
        where: { id: 'invoice-1' },
        data: { ksefStatus: 'ACCEPTED', ksefReference: '1234-KSEF', ksefAcceptedAt: expect.any(Date) },
      });
      const acceptedState = {
        status: 'ACCEPTED',
        ksefReference: '1234-KSEF',
        submittedAt: SUBMITTED_AT,
        acceptedAt: expect.any(Date),
        lastSubmissionId: 'submission-1',
      };
      expect(scenario.transactionClient.invoiceKsefState.upsert).toHaveBeenLastCalledWith({
        where: { invoiceId_environment: { invoiceId: 'invoice-1', environment: 'TEST' } },
        create: { invoiceId: 'invoice-1', environment: 'TEST', ...acceptedState },
        update: acceptedState,
      });
    });

    it('stays SUBMITTED and only writes the legacy submitted timestamp when KSeF has not returned a reference yet', async () => {
      const scenario = createSubmissionScenario({ xmlPath });
      submitInvoice.mockResolvedValue({ invoiceRef: 'invoice-ref', sessionRef: 'session-ref' });

      const result = await submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST');

      expect(result).toEqual({ referenceNumber: 'invoice-ref', sessionReferenceNumber: 'session-ref', submissionId: 'submission-1' });
      expect(scenario.transactionClient.ksefSubmission.update).toHaveBeenCalledTimes(1);
      expect(scenario.transactionClient.ksefSubmission.update).toHaveBeenCalledWith({
        where: { id: 'submission-1' },
        data: { status: 'SUBMITTED', referenceNumber: 'invoice-ref', sessionReferenceNumber: 'session-ref', httpStatusCode: 202 },
      });
      const queuedState = { status: 'OFFLINE_QUEUED', lastSubmissionId: 'submission-1' };
      expect(scenario.transactionClient.invoiceKsefState.upsert.mock.calls[0]).toEqual([{
        where: { invoiceId_environment: { invoiceId: 'invoice-1', environment: 'TEST' } },
        create: { invoiceId: 'invoice-1', environment: 'TEST', ...queuedState },
        update: queuedState,
      }]);
      const submittedState = { status: 'SUBMITTED', submittedAt: SUBMITTED_AT, lastSubmissionId: 'submission-1' };
      expect(scenario.transactionClient.invoiceKsefState.upsert).toHaveBeenLastCalledWith({
        where: { invoiceId_environment: { invoiceId: 'invoice-1', environment: 'TEST' } },
        create: { invoiceId: 'invoice-1', environment: 'TEST', ...submittedState },
        update: submittedState,
      });
      expect(scenario.invoiceUpdate).toHaveBeenCalledWith({
        where: { id: 'invoice-1' },
        data: { ksefStatus: 'SUBMITTED', ksefSubmittedAt: expect.any(Date) },
      });
      expect(scenario.transactionClient.invoice.update).not.toHaveBeenCalled();
    });
  });

  describe('externalMutationStarted ambiguity', () => {
    it('sets the flag before the call and records an ambiguous outcome when the network fails after it', async () => {
      const scenario = createSubmissionScenario({ xmlPath });
      submitInvoice.mockRejectedValue(new TypeError('fetch failed'));

      await expect(
        submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
      ).rejects.toThrow('fetch failed');

      expect(scenario.ksefSubmissionUpdate).toHaveBeenCalledTimes(1);
      expect(scenario.ksefSubmissionUpdate).toHaveBeenCalledWith({
        where: { id: 'submission-1' },
        data: { externalMutationStarted: true },
      });
      expect(scenario.transactionClient.ksefSubmission.update).toHaveBeenCalledWith({
        where: { id: 'submission-1' },
        data: { status: 'PENDING', errorMessage: 'Ambiguous KSeF submission outcome: fetch failed', httpStatusCode: null },
      });
      expect(scenario.transactionClient.invoice.update).toHaveBeenCalledWith({
        where: { id: 'invoice-1' },
        data: { ksefStatus: 'SUBMITTED' },
      });
      expect(scenario.transactionClient.invoiceKsefState.upsert).toHaveBeenLastCalledWith({
        where: { invoiceId_environment: { invoiceId: 'invoice-1', environment: 'TEST' } },
        create: { invoiceId: 'invoice-1', environment: 'TEST', status: 'SUBMITTED', lastSubmissionId: 'submission-1' },
        update: { status: 'SUBMITTED', lastSubmissionId: 'submission-1' },
      });
    });

    it('never sets the flag and queues the invoice for a safe retry when the failure happens before the call', async () => {
      const scenario = createSubmissionScenario({ xmlPath });
      refreshAuthSession.mockRejectedValue(new Error('KSeF auth unavailable'));

      await expect(
        submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
      ).rejects.toThrow('KSeF auth unavailable');

      expect(scenario.ksefSubmissionUpdate).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
      expect(scenario.transactionClient.ksefSubmission.update).toHaveBeenCalledWith({
        where: { id: 'submission-1' },
        data: { status: 'ERROR', errorMessage: 'KSeF auth unavailable', httpStatusCode: null },
      });
      expect(scenario.transactionClient.invoice.update).toHaveBeenCalledWith({
        where: { id: 'invoice-1' },
        data: { ksefStatus: 'OFFLINE_QUEUED' },
      });
      expect(scenario.transactionClient.invoiceKsefState.upsert).toHaveBeenLastCalledWith({
        where: { invoiceId_environment: { invoiceId: 'invoice-1', environment: 'TEST' } },
        create: { invoiceId: 'invoice-1', environment: 'TEST', status: 'OFFLINE_QUEUED', lastSubmissionId: 'submission-1' },
        update: { status: 'OFFLINE_QUEUED', lastSubmissionId: 'submission-1' },
      });
    });
  });

  describe('401 handling', () => {
    it('resets the flag, re-initializes the session with a fresh token and resubmits once', async () => {
      const scenario = createSubmissionScenario({ xmlPath });
      submitInvoice
        .mockRejectedValueOnce(new Error('KSeF request failed with 401'))
        .mockResolvedValueOnce({ invoiceRef: 'invoice-ref', sessionRef: 'session-ref' });

      await submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST');

      expect(scenario.ksefSubmissionUpdate.mock.calls).toEqual([
        [{ where: { id: 'submission-1' }, data: { externalMutationStarted: true } }],
        [{ where: { id: 'submission-1' }, data: { externalMutationStarted: false } }],
        [{ where: { id: 'submission-1' }, data: { externalMutationStarted: true } }],
      ]);
      expect(initAuthSession).toHaveBeenCalledWith({ ksefToken: 'decrypted:token-enc', nip: '8990001122' });
      expect(submitInvoice.mock.calls).toEqual([
        [{ accessToken: 'access-token', xml: ISSUED_XML }],
        [{ accessToken: 'fresh-access-token', xml: ISSUED_XML }],
      ]);
    });

    it('records an ambiguous outcome when the resubmit after a successful re-initialization also fails', async () => {
      const scenario = createSubmissionScenario({ xmlPath });
      submitInvoice
        .mockRejectedValueOnce(new Error('KSeF request failed with 401'))
        .mockRejectedValueOnce(new TypeError('fetch failed'));

      await expect(
        submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
      ).rejects.toThrow('fetch failed');

      expect(scenario.ksefSubmissionUpdate.mock.calls.at(-1)).toEqual([
        { where: { id: 'submission-1' }, data: { externalMutationStarted: true } },
      ]);
      expect(scenario.transactionClient.ksefSubmission.update).toHaveBeenCalledWith({
        where: { id: 'submission-1' },
        data: { status: 'PENDING', errorMessage: 'Ambiguous KSeF submission outcome: fetch failed', httpStatusCode: null },
      });
      expect(scenario.transactionClient.invoice.update).toHaveBeenCalledWith({
        where: { id: 'invoice-1' },
        data: { ksefStatus: 'SUBMITTED' },
      });
    });

    it('leaves the invoice safely retryable when the re-initialization itself fails', async () => {
      const scenario = createSubmissionScenario({ xmlPath });
      submitInvoice.mockRejectedValue(new Error('Unauthorized'));
      initAuthSession.mockRejectedValue(new Error('KSeF auth unavailable'));

      await expect(
        submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
      ).rejects.toThrow('KSeF auth unavailable');

      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(scenario.ksefSubmissionUpdate.mock.calls.at(-1)).toEqual([
        { where: { id: 'submission-1' }, data: { externalMutationStarted: false } },
      ]);
      expect(scenario.transactionClient.ksefSubmission.update).toHaveBeenCalledWith({
        where: { id: 'submission-1' },
        data: { status: 'ERROR', errorMessage: 'KSeF auth unavailable', httpStatusCode: null },
      });
    });

    it('rethrows a non-401 error without re-initializing the session or resubmitting', async () => {
      const scenario = createSubmissionScenario({ xmlPath });
      const serverError = Object.assign(new Error('KSeF responded 500'), { statusCode: 500 });
      submitInvoice.mockRejectedValue(serverError);

      await expect(
        submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
      ).rejects.toBe(serverError);

      expect(initAuthSession).not.toHaveBeenCalled();
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(scenario.transactionClient.ksefSubmission.update).toHaveBeenCalledWith({
        where: { id: 'submission-1' },
        data: { status: 'PENDING', errorMessage: 'Ambiguous KSeF submission outcome: KSeF responded 500', httpStatusCode: 500 },
      });
    });
  });

  describe('retry of an offline-queued invoice', () => {
    it('allows a retry as the next attempt when the previous attempt failed before reaching KSeF', async () => {
      const scenario = createSubmissionScenario({
        xmlPath,
        previousState: { status: 'OFFLINE_QUEUED', previousSubmission: { status: 'ERROR', externalMutationStarted: false } },
      });
      submitInvoice.mockResolvedValue({ invoiceRef: 'invoice-ref', sessionRef: 'session-ref' });

      await submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST', { retryOfflineQueue: true });

      expect(scenario.transactionClient.ksefSubmission.create).toHaveBeenCalledWith({
        data: {
          companyId: 'company-1',
          invoiceId: 'invoice-1',
          environment: 'TEST',
          attemptNumber: 2,
          status: 'PENDING',
          requestHash: crypto.createHash('sha256').update(ISSUED_XML).digest('hex'),
          externalMutationStarted: false,
          submittedAt: expect.any(Date),
        },
      });
    });

    it.each([
      {
        name: 'a plain submit of a queued invoice, even when the previous attempt never reached KSeF',
        options: {},
        previousState: { status: 'OFFLINE_QUEUED', previousSubmission: { status: 'ERROR', externalMutationStarted: false } },
        legacyKsefStatus: 'NOT_SENT',
      },
      {
        name: 'a retry when the previous submission is still PENDING',
        options: { retryOfflineQueue: true },
        previousState: { status: 'OFFLINE_QUEUED', previousSubmission: { status: 'PENDING', externalMutationStarted: false } },
        legacyKsefStatus: 'NOT_SENT',
      },
      {
        name: 'a retry when the invoice state is not OFFLINE_QUEUED',
        options: { retryOfflineQueue: true },
        previousState: { status: 'SUBMITTED', previousSubmission: { status: 'ERROR', externalMutationStarted: false } },
        legacyKsefStatus: 'NOT_SENT',
      },
      {
        name: 'a submit when only the legacy invoice status shows it was already sent',
        options: {},
        previousState: undefined,
        legacyKsefStatus: 'SUBMITTED',
      },
    ])('rejects $name before contacting KSeF', async ({ options, previousState, legacyKsefStatus }) => {
      const scenario = createSubmissionScenario({ xmlPath, previousState, legacyKsefStatus });

      await expect(
        submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST', options)
      ).rejects.toBeInstanceOf(KsefSubmissionConflictError);

      expect(scenario.transactionClient.ksefSubmission.create).not.toHaveBeenCalled();
      expect(refreshAuthSession).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it('rejects a retry when the previous attempt may already have reached KSeF', async () => {
      const scenario = createSubmissionScenario({
        xmlPath,
        previousState: { status: 'OFFLINE_QUEUED', previousSubmission: { status: 'ERROR', externalMutationStarted: true } },
      });

      await expect(
        submitInvoiceToKsef(scenario.prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST', { retryOfflineQueue: true })
      ).rejects.toBeInstanceOf(KsefSubmissionConflictError);

      expect(scenario.transactionClient.ksefSubmission.create).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });
  });
});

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
