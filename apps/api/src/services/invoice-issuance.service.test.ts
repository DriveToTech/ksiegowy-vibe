import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import type { FastifyBaseLogger } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { InvoiceIssuanceService } from './invoice-issuance.service.js';

const { issueInvoice, finalizeInvoiceIssuance, saveFile, readFile } = vi.hoisted(() => ({
  issueInvoice: vi.fn(),
  finalizeInvoiceIssuance: vi.fn(),
  saveFile: vi.fn(),
  readFile: vi.fn(),
}));

vi.mock('./invoice-issuance-transaction.service.js', () => ({ issueInvoice, finalizeInvoiceIssuance }));
vi.mock('./storage/local-fs.js', () => ({ saveFile, readFile }));
vi.mock('./backup/company-backup-policy.js', () => ({ triggerCompanyBackupAfterInvoiceIssued: vi.fn() }));

const input = { companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST' as const };

describe('InvoiceIssuanceService', () => {
  afterEach(() => vi.resetAllMocks());

  describe('issueInvoice()', () => {
    it('does not finalize when a file cannot be persisted', async () => {
      issueInvoice.mockResolvedValue({ invoice: { issueDate: new Date() }, pdfBuffer: Buffer.from('pdf'), xmlString: '<xml/>' });
      saveFile.mockRejectedValue(new Error('disk full'));
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1', environment: 'TEST', status: 'DRAFT' }) } as never)
        .build();

      const result = new InvoiceIssuanceService(prisma, Builder<FastifyBaseLogger>().build(), './storage').issueInvoice(input);

      await expect(result).rejects.toThrow('disk full');
      expect(finalizeInvoiceIssuance).not.toHaveBeenCalled();
    });

    it('requires manual recovery for an issued invoice whose files cannot be read', async () => {
      readFile.mockRejectedValue(new Error('ENOENT'));
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1', environment: 'TEST', status: 'ISSUED' }) } as never)
        .fileRecord({ findMany: vi.fn().mockResolvedValue([{ id: 'pdf-1', type: 'outgoing_pdf' }, { id: 'xml-1', type: 'outgoing_xml' }]) } as never)
        .build();

      const result = new InvoiceIssuanceService(prisma, Builder<FastifyBaseLogger>().build(), './storage').issueInvoice(input);

      await expect(result).rejects.toStrictEqual(new InvoiceDomainError(
        'INVOICE_ISSUANCE_ARTIFACTS_MISSING',
        'Issued invoice artifacts are missing; manual artifact recovery is required',
        { isCodeHidden: true },
      ));
      expect(issueInvoice).not.toHaveBeenCalled();
    });
  });
});
