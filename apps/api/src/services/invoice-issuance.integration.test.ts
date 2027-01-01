import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// Only the external edges are replaced: PDF rendering and the xmllint-based XSD check.
vi.mock('@ksiegowy/pdf-templates', () => ({
  generateInvoicePdf: vi.fn(async () => Buffer.from('%PDF-integration-test')),
}));
vi.mock('@ksiegowy/fa3-xml', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  validateFa3XmlAgainstXsd: vi.fn(async () => ({ valid: true, errors: [] })),
}));

import { createCompanyFixture, createIntegrationDatabase, removeCompanyFixtures, type CompanyFixture } from './integration/company-fixture.js';
import { createInvoiceDraft, type CreateInvoiceDraftInput } from './invoice-draft-creation.service.js';
import {
  finalizeInvoiceIssuance,
  issueInvoice,
  type IssuedInvoiceResult,
} from './invoice-issuance-transaction.service.js';
import { saveFile } from './storage/local-fs.js';

const STALE_ISSUING_AGE_MILLISECONDS = 10 * 60 * 1000;

describe('invoice issuance', () => {
  let database: PrismaClient;
  let storageBase: string;
  const createdCompanyIds: string[] = [];

  const createFixtureWithDraft = async (): Promise<{ fixture: CompanyFixture; invoiceId: string }> => {
    const fixture = await createCompanyFixture(database, (companyId) => createdCompanyIds.push(companyId));
    const draftInput = Builder<CreateInvoiceDraftInput>()
      .companyId(fixture.companyId)
      .environment('TEST')
      .contractorId(fixture.contractorId)
      .issueDate('2026-12-10')
      .lines([{ position: 1, name: 'Consulting', quantity: '1', unitNetPrice: '100.00', vatRate: '23' }])
      .build();
    const draft = await createInvoiceDraft(database, draftInput);
    return { fixture, invoiceId: draft.id };
  };

  const storeArtifacts = async (companyId: string, invoiceId: string, issuance: IssuedInvoiceResult): Promise<void> => {
    const artifacts = [
      { type: 'outgoing_pdf', ext: 'pdf', mimeType: 'application/pdf', data: issuance.pdfBuffer },
      { type: 'outgoing_xml', ext: 'xml', mimeType: 'application/xml', data: Buffer.from(issuance.xmlString) },
    ];
    for (const artifact of artifacts) {
      await saveFile(database, { ...artifact, companyId, invoiceId, environment: 'TEST', storageBase });
    }
  };

  const readInvoiceSequence = async (companyId: string): Promise<unknown> => {
    const company = await database.company.findUniqueOrThrow({ where: { id: companyId }, select: { invoiceSeq: true } });
    return company.invoiceSeq;
  };

  const backdateIssuingStart = (invoiceId: string) => database.invoice.update({
    where: { id: invoiceId },
    data: { issuingStartedAt: new Date(Date.now() - STALE_ISSUING_AGE_MILLISECONDS) },
  });

  beforeAll(async () => {
    database = createIntegrationDatabase();
    storageBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ksiegowy-issuance-'));
  });

  afterEach(async () => {
    await removeCompanyFixtures(database, createdCompanyIds);
  });

  afterAll(async () => {
    await database.$disconnect();
    await fs.rm(storageBase, { recursive: true, force: true });
  });

  describe('issueInvoice()', () => {
    it('reserves a draft as ISSUING with the next invoice number', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();

      const issuance = await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');

      expect(issuance.invoice.status).toBe('ISSUING');
      expect(issuance.invoice.invoiceNumber).toBe('FV 1/12/2026');
    });

    it('lets exactly one of two attempts reserve the draft while both overlap on the invoice row lock', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();
      // A separate transaction holds the invoice row lock so both attempts start while it is open.
      // Without the reservation lock both would read DRAFT and both would be issued.
      let releaseRowLock!: () => void;
      let markRowLocked!: () => void;
      const rowLocked = new Promise<void>((resolve) => { markRowLocked = resolve; });
      const rowLockReleased = new Promise<void>((resolve) => { releaseRowLock = resolve; });
      const rowLockHolder = database.$transaction(async (transactionClient) => {
        await transactionClient.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} FOR UPDATE`;
        markRowLocked();
        await rowLockReleased;
      }, { timeout: 30_000 });
      await rowLocked;

      const attempts = Promise.allSettled([
        issueInvoice(database, invoiceId, fixture.companyId, 'TEST'),
        issueInvoice(database, invoiceId, fixture.companyId, 'TEST'),
      ]);
      await new Promise((resolve) => setTimeout(resolve, 500));
      releaseRowLock();
      await rowLockHolder;
      const outcomes = await attempts;

      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      const rejection = outcomes.find((outcome) => outcome.status === 'rejected') as PromiseRejectedResult;
      expect(rejection.reason.message).toBe(`Invoice ${invoiceId} issuance is already in progress`);
      expect(await readInvoiceSequence(fixture.companyId)).toEqual({ '2026-12': 1 });
    });

    it('resets a stale ISSUING invoice without artifacts to DRAFT and keeps its reserved number on retry', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();
      await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');
      await backdateIssuingStart(invoiceId);

      await expect(issueInvoice(database, invoiceId, fixture.companyId, 'TEST'))
        .rejects.toThrow(`Invoice ${invoiceId} issuance was stale and reset to DRAFT; retry issuance`);
      const resetInvoice = await database.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      expect(resetInvoice.status).toBe('DRAFT');
      expect(resetInvoice.issuingStartedAt).toBeNull();
      expect(resetInvoice.invoiceNumber).toBe('FV 1/12/2026');

      const retried = await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');

      expect(retried.invoice.status).toBe('ISSUING');
      expect(retried.invoice.invoiceNumber).toBe('FV 1/12/2026');
      expect(await readInvoiceSequence(fixture.companyId)).toEqual({ '2026-12': 1 });
    });

    it('re-reserves a stale ISSUING invoice that already has both valid artifacts, keeping its number, and it can then be finalized', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();
      const firstIssuance = await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');
      await storeArtifacts(fixture.companyId, invoiceId, firstIssuance);
      await backdateIssuingStart(invoiceId);

      const retried = await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');
      const finalized = await finalizeInvoiceIssuance(database, invoiceId, fixture.companyId, 'TEST', retried.pdfChecksum, retried.xmlChecksum);

      expect(retried.invoice.invoiceNumber).toBe('FV 1/12/2026');
      expect(finalized.status).toBe('ISSUED');
      expect(finalized.invoiceNumber).toBe('FV 1/12/2026');
      expect(await readInvoiceSequence(fixture.companyId)).toEqual({ '2026-12': 1 });
    });

    it('rejects a recent ISSUING invoice as already in progress', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();
      await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');

      await expect(issueInvoice(database, invoiceId, fixture.companyId, 'TEST'))
        .rejects.toThrow(`Invoice ${invoiceId} issuance is already in progress`);
    });
  });

  describe('finalizeInvoiceIssuance()', () => {
    it('keeps the invoice ISSUING until both artifacts are stored, then marks it ISSUED', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();
      const issuance = await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');

      await expect(finalizeInvoiceIssuance(database, invoiceId, fixture.companyId, 'TEST', issuance.pdfChecksum, issuance.xmlChecksum))
        .rejects.toThrow('Invoice artifacts are not both persisted; invoice remains ISSUING');
      await storeArtifacts(fixture.companyId, invoiceId, issuance);
      const finalized = await finalizeInvoiceIssuance(database, invoiceId, fixture.companyId, 'TEST', issuance.pdfChecksum, issuance.xmlChecksum);

      expect(finalized.status).toBe('ISSUED');
      expect(finalized.issuingStartedAt).toBeNull();
      expect(finalized.issuedAt).toBeInstanceOf(Date);
    });
  });
});
