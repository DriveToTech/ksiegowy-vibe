// Live test: real PostgreSQL and the official KSeF TEST environment. Run through `pnpm test:ksef-live`.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { KsefClientError } from '@ksiegowy/ksef-client';
import { encrypt } from '@ksiegowy/shared-utils';
import { Builder } from 'builder-pattern';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// PDF rendering needs a browser and is not part of the KSeF flow; XML building and XSD validation stay real.
vi.mock('@ksiegowy/pdf-templates', () => ({
  generateInvoicePdf: vi.fn(async () => Buffer.from('%PDF-ksef-live-test')),
}));

import { createIntegrationDatabase, removeCompanyFixtures } from './integration/company-fixture.js';
import { createInvoiceDraft, type CreateInvoiceDraftInput } from './invoice-draft-creation.service.js';
import { InvoiceIssuanceService } from './invoice-issuance.service.js';
import { submitInvoiceToKsef } from './invoice-ksef-submission.service.js';
import { pollKsefSubmissionStatus } from './ksef-submission-status.service.js';

const COMPANY_NAME = 'KSeF live test seller';
const STATUS_POLL_ATTEMPTS = 40;
const STATUS_POLL_DELAY_MILLISECONDS = 3_000;

describe('KSeF submission against the KSeF TEST environment', () => {
  let database: PrismaClient;
  let storageBase: string;
  const createdCompanyIds: string[] = [];

  beforeAll(async () => {
    database = createIntegrationDatabase();
    storageBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ksiegowy-ksef-live-'));
  });

  afterAll(async () => {
    await removeCompanyFixtures(database, createdCompanyIds);
    await database.$disconnect();
    await fs.rm(storageBase, { recursive: true, force: true });
  });

  describe('submitInvoiceToKsef()', () => {
    it('submits an issued invoice and stores the ACCEPTED state', async () => {
      const journey = async (): Promise<void> => {
        const ksefToken = process.env.KSEF_TEST_TOKEN;
        const nip = process.env.KSEF_TEST_NIP;
        if (!ksefToken || !nip) throw new Error('KSEF_TEST_TOKEN and KSEF_TEST_NIP are required.');

        const encryptionKey = crypto.randomBytes(32).toString('hex');
        const encryptedToken = encrypt(ksefToken, encryptionKey);
        // The seller NIP is unique, so a company left by an interrupted run would block this one.
        await database.company.deleteMany({ where: { nip, name: COMPANY_NAME } });
        const company = await database.company.create({
          data: {
            name: COMPANY_NAME,
            nip,
            addressLine1: 'ul. Testowa 1',
            addressLine2: '00-001 Warszawa',
            // KSeF rejects a repeated seller NIP + invoice number as a duplicate.
            invoiceNumberPattern: `LIVE-API/${Date.now()}/{SEQ}`,
            // 'TEST' is a literal: these tests must never be configurable to reach another environment.
            ksefCredentials: { create: { environment: 'TEST', tokenEnc: encryptedToken.enc, tokenIv: encryptedToken.iv } },
          },
        });
        createdCompanyIds.push(company.id);
        const contractor = await database.contractor.create({
          data: { companyId: company.id, name: 'Synthetic Buyer', nip: '9876543210', addressLine1: 'ul. Przykladowa 2' },
        });
        const draft = await createInvoiceDraft(database, Builder<CreateInvoiceDraftInput>()
          .companyId(company.id)
          .environment('TEST')
          .contractorId(contractor.id)
          .issueDate(new Date().toISOString().slice(0, 10))
          .lines([{ position: 1, name: 'Synthetic service', quantity: '1', unitNetPrice: '100.00', vatRate: '23' }])
          .build());
        await new InvoiceIssuanceService(database, Fastify().log, storageBase)
          .issueInvoice({ companyId: company.id, invoiceId: draft.id, environment: 'TEST' });

        const submission = await submitInvoiceToKsef(database, draft.id, company.id, encryptionKey, 'TEST');
        let result = await pollKsefSubmissionStatus(database, submission.submissionId, company.id, encryptionKey);
        for (let attempt = 1; attempt < STATUS_POLL_ATTEMPTS && result.status === 'pending'; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, STATUS_POLL_DELAY_MILLISECONDS));
          result = await pollKsefSubmissionStatus(database, submission.submissionId, company.id, encryptionKey);
        }

        expect(result.status).toBe('accepted');
        const storedInvoice = await database.invoice.findUniqueOrThrow({
          where: { id: draft.id },
          select: {
            ksefStatus: true,
            ksefReference: true,
            ksefStates: { select: { environment: true, status: true, ksefReference: true } },
            ksefSubmissions: { select: { status: true, ksefReference: true } },
          },
        });
        const ksefReference = result.ksefReferenceNumber;
        expect(ksefReference).toEqual(expect.any(String));
        expect(storedInvoice).toEqual({
          ksefStatus: 'ACCEPTED',
          ksefReference,
          ksefStates: [{ environment: 'TEST', status: 'ACCEPTED', ksefReference }],
          ksefSubmissions: [{ status: 'ACCEPTED', ksefReference }],
        });
      };

      // KsefClientError carries the raw response body and CI logs are public, so report codes only.
      await journey().catch((error: unknown) => {
        if (!(error instanceof KsefClientError)) throw error;
        throw new Error(`${error.code}: HTTP status ${error.statusCode ?? 'none'}, KSeF status ${error.ksefStatusCode ?? 'none'}`);
      });
    });
  });
});
