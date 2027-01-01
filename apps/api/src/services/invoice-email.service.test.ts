import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import type { FastifyBaseLogger } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvoiceDomainError, type InvoiceDomainErrorCode } from '../lib/invoice-domain-error.js';
import { InvoiceEmailService } from './invoice-email.service.js';

const { send, readFile } = vi.hoisted(() => ({ send: vi.fn(), readFile: vi.fn() }));

vi.mock('resend', () => ({
  Resend: class {
    public readonly emails = { send };
  },
}));
vi.mock('./storage/local-fs.js', () => ({ readFile }));

const input = { companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST' as const };

const createPrisma = ({
  companyId = 'company-1',
  environment = 'TEST',
  contractorEmail = 'buyer@example.com' as string | null,
  pdfRecord = { id: 'file-1' } as { id: string } | null,
} = {}) => Builder<PrismaClient>()
  .invoice({
    findUnique: vi.fn().mockResolvedValue({
      companyId,
      environment,
      contractorId: 'contractor-1',
      invoiceNumber: 'FV/1/2026',
      company: { name: 'Seller', email: 'seller@example.com', nip: '1234567890' },
    }),
  } as never)
  .contractor({ findUnique: vi.fn().mockResolvedValue({ email: contractorEmail }) } as never)
  .fileRecord({ findFirst: vi.fn().mockResolvedValue(pdfRecord) } as never)
  .build();

const hiddenError = (code: InvoiceDomainErrorCode, message: string) =>
  new InvoiceDomainError(code, message, { isCodeHidden: true });

const createLogger = () => Builder<FastifyBaseLogger>().info(vi.fn()).error(vi.fn()).build();

describe('InvoiceEmailService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetAllMocks();
  });

  describe('sendInvoiceEmail()', () => {
    it('sends the invoice PDF to the contractor', async () => {
      vi.stubEnv('RESEND_API_KEY', 'test-key');
      readFile.mockResolvedValue({ data: Buffer.from('pdf') });
      send.mockResolvedValue({ data: { id: 'email-1' }, error: null });

      const result = await new InvoiceEmailService(createPrisma(), createLogger()).sendInvoiceEmail(input);

      expect(result).toEqual({ emailId: 'email-1' });
      expect(send).toHaveBeenCalledWith({
        from: 'Seller <seller@example.com>',
        to: 'buyer@example.com',
        subject: 'Faktura FV/1/2026 — Seller',
        html: '<p>W załączniku przesyłamy fakturę <strong>FV/1/2026</strong>.</p>',
        attachments: [{ filename: 'faktura-FV-1-2026.pdf', content: Buffer.from('pdf').toString('base64') }],
      });
    });

    it.each([
      ['another company', { companyId: 'company-2' }, 'INVOICE_NOT_FOUND', 'Invoice not found'],
      ['another environment', { environment: 'PRODUCTION' }, 'INVOICE_NOT_FOUND', 'Invoice not found'],
      ['a contractor without e-mail', { contractorEmail: null }, 'CONTRACTOR_EMAIL_MISSING', 'Contractor has no email address configured'],
      ['no PDF record', { pdfRecord: null }, 'INVOICE_PDF_NOT_FOUND', 'PDF not found — issue the invoice first'],
    ] as const)('rejects %s without sending', async (_label, overrides, code, message) => {
      vi.stubEnv('RESEND_API_KEY', 'test-key');

      const result = new InvoiceEmailService(createPrisma(overrides), createLogger()).sendInvoiceEmail(input);

      await expect(result).rejects.toStrictEqual(hiddenError(code, message));
      expect(send).not.toHaveBeenCalled();
    });

    it('rejects when Resend is not configured', async () => {
      vi.stubEnv('RESEND_API_KEY', '');

      const result = new InvoiceEmailService(createPrisma(), createLogger()).sendInvoiceEmail(input);

      await expect(result).rejects.toStrictEqual(
        hiddenError('EMAIL_DELIVERY_NOT_CONFIGURED', 'RESEND_API_KEY is not configured — email sending is disabled'),
      );
      expect(send).not.toHaveBeenCalled();
    });

    it('rejects when the PDF file is missing from storage', async () => {
      vi.stubEnv('RESEND_API_KEY', 'test-key');
      readFile.mockRejectedValue(new Error('ENOENT'));

      const result = new InvoiceEmailService(createPrisma(), createLogger()).sendInvoiceEmail(input);

      await expect(result).rejects.toStrictEqual(hiddenError('INVOICE_PDF_FILE_MISSING', 'PDF file missing from storage'));
      expect(send).not.toHaveBeenCalled();
    });

    it('reports a delivery failure', async () => {
      vi.stubEnv('RESEND_API_KEY', 'test-key');
      readFile.mockResolvedValue({ data: Buffer.from('pdf') });
      send.mockResolvedValue({ data: null, error: { message: 'rejected' } });

      const result = new InvoiceEmailService(createPrisma(), createLogger()).sendInvoiceEmail(input);

      await expect(result).rejects.toStrictEqual(hiddenError('EMAIL_DELIVERY_FAILED', 'Email delivery failed'));
    });
  });
});
