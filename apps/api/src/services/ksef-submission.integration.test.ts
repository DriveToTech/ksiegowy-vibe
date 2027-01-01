import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// Only the KSeF HTTP client is replaced; the database, row lock and storage are real.
const refreshAuthSession = vi.fn();
const submitInvoice = vi.fn();
vi.mock('@ksiegowy/ksef-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createKsefClient: vi.fn(() => ({ refreshAuthSession, submitInvoice })),
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { encrypt } from '@ksiegowy/shared-utils';
import { createCompanyFixture, createIntegrationDatabase, removeCompanyFixtures } from './integration/company-fixture.js';
import { KsefSubmissionConflictError, submitInvoiceToKsef } from './invoice-ksef-submission.service.js';
import { saveFile } from './storage/local-fs.js';

const ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CONCURRENT_SUBMIT_COUNT = 5;
const OVERLAP_WAIT_MILLISECONDS = 1_000;

/**
 * Makes the lock transactions of all callers overlap deterministically: each caller waits, right after its
 * invoice row read, until every caller has reached that point. With the row lock only one caller can get
 * there, so the others stay blocked and the wait ends by timeout; without the lock all callers read the same
 * NOT_SENT state before any of them writes. The losers are rejected at the locked read (the winner's lock
 * transaction commits before the KSeF call), so the KSeF call duration is irrelevant.
 */
const withOverlappingLockTransactions = (database: PrismaClient): PrismaClient => {
  let arrivedCallers = 0;
  let allCallersArrived!: () => void;
  const everyoneArrived = new Promise<void>((resolve) => { allCallersArrived = resolve; });

  return new Proxy(database, {
    get(target, property) {
      if (property !== '$transaction') return Reflect.get(target, property) as unknown;
      return (callback: (transactionClient: PrismaClient) => Promise<unknown>, options?: object) =>
        target.$transaction(async (transactionClient) => callback(new Proxy(transactionClient as PrismaClient, {
          get(client, clientProperty) {
            const value = Reflect.get(client, clientProperty) as unknown;
            if (clientProperty !== '$queryRaw') return value;
            return async (...queryArguments: unknown[]) => {
              const rows = await (value as (...input: unknown[]) => Promise<unknown>).apply(client, queryArguments);
              if (++arrivedCallers === CONCURRENT_SUBMIT_COUNT) allCallersArrived();
              await Promise.race([everyoneArrived, new Promise((resolve) => setTimeout(resolve, OVERLAP_WAIT_MILLISECONDS))]);
              return rows;
            };
          },
        })), options);
    },
  });
};

describe('KSeF submission', () => {
  let database: PrismaClient;
  let storageBase: string;
  const createdCompanyIds: string[] = [];

  beforeAll(async () => {
    database = createIntegrationDatabase();
    storageBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ksiegowy-ksef-submission-'));
  });

  afterEach(async () => {
    vi.clearAllMocks();
    await removeCompanyFixtures(database, createdCompanyIds);
  });

  afterAll(async () => {
    await database.$disconnect();
    await fs.rm(storageBase, { recursive: true, force: true });
  });

  describe('submitInvoiceToKsef()', () => {
    it('creates exactly one submission and calls KSeF once when several submits overlap', async () => {
      const fixture = await createCompanyFixture(database, (companyId) => createdCompanyIds.push(companyId));
      const invoice = await database.invoice.create({
        data: {
          companyId: fixture.companyId,
          environment: 'TEST',
          contractorId: fixture.contractorId,
          status: 'ISSUED',
          invoiceNumber: 'FV 1/12/2026',
          issueDate: new Date('2026-12-10'),
        },
      });
      await saveFile(database, {
        companyId: fixture.companyId,
        invoiceId: invoice.id,
        environment: 'TEST',
        type: 'outgoing_xml',
        ext: 'xml',
        mimeType: 'application/xml',
        data: Buffer.from('<Faktura>integration</Faktura>'),
        storageBase,
      });
      const encryptedRefreshToken = encrypt('refresh-token', ENCRYPTION_KEY);
      await database.ksefSession.create({
        data: {
          companyId: fixture.companyId,
          environment: 'TEST',
          tokenEnc: encryptedRefreshToken.enc,
          tokenIv: encryptedRefreshToken.iv,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      refreshAuthSession.mockResolvedValue('access-token');
      submitInvoice.mockResolvedValue({ invoiceRef: 'invoice-ref', sessionRef: 'session-ref' });
      const overlappingDatabase = withOverlappingLockTransactions(database);

      const outcomes = await Promise.allSettled(
        Array.from({ length: CONCURRENT_SUBMIT_COUNT }, () =>
          submitInvoiceToKsef(overlappingDatabase, invoice.id, fixture.companyId, ENCRYPTION_KEY, 'TEST')
        )
      );

      const rejections = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      expect(rejections).toHaveLength(CONCURRENT_SUBMIT_COUNT - 1);
      rejections.forEach((rejection) => expect(rejection.reason).toBeInstanceOf(KsefSubmissionConflictError));
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      const submissions = await database.ksefSubmission.findMany({ where: { invoiceId: invoice.id } });
      expect(submissions).toHaveLength(1);
      expect(submissions[0]).toMatchObject({ attemptNumber: 1, status: 'SUBMITTED', externalMutationStarted: true });
    });
  });
});
