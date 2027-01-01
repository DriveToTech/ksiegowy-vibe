import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { afterEach, describe, expect, it, vi } from 'vitest';

const refreshAuthSession = vi.fn();
const initAuthSession = vi.fn();
const submitInvoice = vi.fn();
const pollInvoiceStatus = vi.fn();

vi.mock('@ksiegowy/ksef-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createKsefClient: vi.fn((input: { environment: 'test' | 'production' }) => ({
    environment: input.environment,
    refreshAuthSession,
    initAuthSession,
    submitInvoice,
    pollInvoiceStatus,
  })),
  invoiceRejectionStatusCodes: new Set([400, 410, 415, 430, 435, 440, 450]),
}));

vi.mock('@ksiegowy/shared-utils', () => ({
  decrypt: vi.fn((value: string) => `decrypted:${value}`),
  encrypt: vi.fn((value: string) => ({ enc: `encrypted:${value}`, iv: 'generated-iv' })),
}));

import { retryOfflineQueue } from './ksef-offline-queue.service.js';

describe('retryOfflineQueue()', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('records a blocked stored XML once on the queued submission and does not call KSeF', async () => {
    const ksefSubmissionUpdate = vi.fn(async () => ({}));
    const prisma = Builder<PrismaClient>()
      .ksefSubmission({
        findMany: vi.fn(async () => []),
        update: ksefSubmissionUpdate,
      } as never)
      .invoiceKsefState({
        findMany: vi.fn(async () => [
          {
            environment: 'TEST',
            lastSubmission: { id: 'submission-1', status: 'ERROR', externalMutationStarted: false, errorMessage: 'KSeF unavailable' },
            invoice: { id: 'invoice-1', companyId: 'company-1' },
          },
        ]),
      } as never)
      .fileRecord({ findFirst: vi.fn(async () => null) } as never)
      .build();
    const logger = { info: vi.fn(), error: vi.fn() };

    await retryOfflineQueue(prisma, 'encryption-key', logger);

    expect(ksefSubmissionUpdate).toHaveBeenCalledWith({
      where: { id: 'submission-1' },
      data: { errorMessage: 'Stored XML unavailable: no checksummed XML record exists' },
    });
    expect(logger.error).toHaveBeenCalledWith(
      { invoiceId: 'invoice-1', reason: 'no checksummed XML record exists', cause: undefined },
      'KSeF offline retry: stored XML is unavailable; invoice stays queued until the artifact is restored',
    );
    expect(submitInvoice).not.toHaveBeenCalled();
  });

  it('does not log or write again when the same block was already recorded', async () => {
    const ksefSubmissionUpdate = vi.fn(async () => ({}));
    const prisma = Builder<PrismaClient>()
      .ksefSubmission({ findMany: vi.fn(async () => []), update: ksefSubmissionUpdate } as never)
      .invoiceKsefState({
        findMany: vi.fn(async () => [
          {
            environment: 'TEST',
            lastSubmission: {
              id: 'submission-1',
              status: 'ERROR',
              externalMutationStarted: false,
              errorMessage: 'Stored XML unavailable: no checksummed XML record exists',
            },
            invoice: { id: 'invoice-1', companyId: 'company-1' },
          },
        ]),
      } as never)
      .fileRecord({ findFirst: vi.fn(async () => null) } as never)
      .build();
    const logger = { info: vi.fn(), error: vi.fn() };

    await retryOfflineQueue(prisma, 'encryption-key', logger);

    expect(ksefSubmissionUpdate).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });
});
