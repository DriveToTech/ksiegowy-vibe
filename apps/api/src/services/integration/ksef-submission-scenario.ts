import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import crypto from 'node:crypto';
import { vi } from 'vitest';

export const SUBMITTED_AT = new Date('2026-12-10T10:00:00.000Z');
export const ISSUED_XML = '<Faktura>issued</Faktura>';

export interface SubmissionScenarioInput {
  readonly xmlPath: string;
  /** Existing InvoiceKsefState row and the submission it points to, when the invoice was submitted before. */
  /** Legacy Invoice.ksefStatus read under the lock; only consulted when no InvoiceKsefState row exists. */
  readonly legacyKsefStatus?: string;
  readonly previousState?: { status: string; previousSubmission: { status: string; externalMutationStarted: boolean } };
}

/** Prisma double for one invoice with a stored XML, a live KSeF session and a transaction that shares one client. */
export const createSubmissionScenario = (input: SubmissionScenarioInput) => {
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
