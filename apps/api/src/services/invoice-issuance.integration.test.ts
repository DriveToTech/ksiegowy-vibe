import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import type * as Fa3Xml from '@ksiegowy/fa3-xml';
import { Builder } from 'builder-pattern';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// Only the external edges are replaced: PDF rendering and the xmllint-based XSD check.
vi.mock('@ksiegowy/pdf-templates', () => ({
  generateInvoicePdf: vi.fn(async () => Buffer.from('%PDF-integration-test')),
}));
vi.mock('@ksiegowy/fa3-xml', async (importOriginal) => ({
  ...(await importOriginal<typeof Fa3Xml>()),
  validateFa3XmlAgainstXsd: vi.fn(() => ({ valid: true, errors: [] })),
}));

import { createCompanyFixture, createIntegrationDatabase, removeCompanyFixture, type CompanyFixture } from './integration/company-fixture.js';
import { createInvoiceDraft, finalizeInvoiceIssuance, issueInvoice, type CreateInvoiceDraftInput } from './invoice.service.js';
import { saveFile } from './storage/local-fs.js';

describe('invoice issuance on PostgreSQL', () => {
  let database: PrismaClient;
  let storageBase: string;
  const createdCompanyIds: string[] = [];

  const createDraft = async (fixture: CompanyFixture): Promise<string> => {
    const input = Builder<CreateInvoiceDraftInput>()
      .companyId(fixture.companyId)
      .environment('TEST')
      .contractorId(fixture.contractorId)
      .issueDate('2026-12-10')
      .lines([{ position: 1, name: 'Consulting', quantity: '1', unitNetPrice: '100.00', vatRate: '23' }])
      .build();
    return (await createInvoiceDraft(database, input)).id;
  };

  const createFixtureWithDraft = async (): Promise<{ fixture: CompanyFixture; invoiceId: string }> => {
    const fixture = await createCompanyFixture(database);
    createdCompanyIds.push(fixture.companyId);
    return { fixture, invoiceId: await createDraft(fixture) };
  };

  beforeAll(async () => {
    database = createIntegrationDatabase();
    storageBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ksiegowy-issuance-'));
  });

  afterEach(async () => {
    await Promise.all(createdCompanyIds.splice(0).map((companyId) => removeCompanyFixture(database, companyId)));
  });

  afterAll(async () => {
    await database.$disconnect();
    await fs.rm(storageBase, { recursive: true, force: true });
  });

  describe('issueInvoice() and finalizeInvoiceIssuance()', () => {
    it('moves a draft to ISSUING and then to ISSUED once both artifacts are stored', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();

      const issuance = await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');
      expect(issuance.invoice.status).toBe('ISSUING');
      expect(issuance.invoice.invoiceNumber).toBe('FV 1/12/2026');

      await expect(finalizeInvoiceIssuance(database, invoiceId, fixture.companyId, 'TEST', issuance.pdfChecksum, issuance.xmlChecksum))
        .rejects.toThrow('Invoice artifacts are not both persisted; invoice remains ISSUING');

      const artifacts = [
        { type: 'outgoing_pdf', ext: 'pdf', mimeType: 'application/pdf', data: issuance.pdfBuffer },
        { type: 'outgoing_xml', ext: 'xml', mimeType: 'application/xml', data: Buffer.from(issuance.xmlString) },
      ];
      for (const artifact of artifacts) {
        await saveFile(database, { ...artifact, companyId: fixture.companyId, invoiceId, environment: 'TEST', storageBase });
      }
      const finalized = await finalizeInvoiceIssuance(database, invoiceId, fixture.companyId, 'TEST', issuance.pdfChecksum, issuance.xmlChecksum);

      expect(finalized.status).toBe('ISSUED');
      expect(finalized.issuingStartedAt).toBeNull();
      expect(finalized.issuedAt).toBeInstanceOf(Date);
    });

    it('lets exactly one of two concurrent issuance attempts reserve the draft', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();

      const outcomes = await Promise.allSettled([
        issueInvoice(database, invoiceId, fixture.companyId, 'TEST'),
        issueInvoice(database, invoiceId, fixture.companyId, 'TEST'),
      ]);

      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      const rejection = outcomes.find((outcome) => outcome.status === 'rejected') as PromiseRejectedResult;
      expect(rejection.reason.message).toBe(`Invoice ${invoiceId} issuance is already in progress`);
      const company = await database.company.findUniqueOrThrow({ where: { id: fixture.companyId }, select: { invoiceSeq: true } });
      expect(company.invoiceSeq).toEqual({ '2026-12': 1 });
    });

    it('resets a stale ISSUING invoice without artifacts to DRAFT and keeps its reserved number on retry', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();
      await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');
      await database.invoice.update({ where: { id: invoiceId }, data: { issuingStartedAt: new Date(Date.now() - 10 * 60 * 1000) } });

      await expect(issueInvoice(database, invoiceId, fixture.companyId, 'TEST'))
        .rejects.toThrow(`Invoice ${invoiceId} issuance was stale and reset to DRAFT; retry issuance`);
      const resetInvoice = await database.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      expect(resetInvoice.status).toBe('DRAFT');
      expect(resetInvoice.issuingStartedAt).toBeNull();
      expect(resetInvoice.invoiceNumber).toBe('FV 1/12/2026');

      const retried = await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');

      expect(retried.invoice.status).toBe('ISSUING');
      expect(retried.invoice.invoiceNumber).toBe('FV 1/12/2026');
      const company = await database.company.findUniqueOrThrow({ where: { id: fixture.companyId }, select: { invoiceSeq: true } });
      expect(company.invoiceSeq).toEqual({ '2026-12': 1 });
    });

    it('rejects a recent ISSUING invoice as already in progress', async () => {
      const { fixture, invoiceId } = await createFixtureWithDraft();
      await issueInvoice(database, invoiceId, fixture.companyId, 'TEST');

      await expect(issueInvoice(database, invoiceId, fixture.companyId, 'TEST'))
        .rejects.toThrow(`Invoice ${invoiceId} issuance is already in progress`);
    });
  });
});
