import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import type { FastifyBaseLogger } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvoiceEmailService } from './invoice-email.service.js';

const { send, readFile } = vi.hoisted(() => ({ send: vi.fn(), readFile: vi.fn() }));

vi.mock('resend', () => ({
  Resend: class {
    public readonly emails = { send };
  },
}));
vi.mock('./storage/local-fs.js', () => ({ readFile }));

const input = { companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST' as const };

const createPrisma = (contractorEmail: string | null) => Builder<PrismaClient>()
  .invoice({
    findUnique: vi.fn().mockResolvedValue({
      companyId: 'company-1',
      environment: 'TEST',
      contractorId: 'contractor-1',
      invoiceNumber: 'FV/1/2026',
      company: { name: 'Seller', email: 'seller@example.com', nip: '1234567890' },
    }),
  } as never)
  .contractor({ findUnique: vi.fn().mockResolvedValue({ email: contractorEmail }) } as never)
  .fileRecord({ findFirst: vi.fn().mockResolvedValue({ id: 'file-1' }) } as never)
  .build();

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

      const result = await new InvoiceEmailService(createPrisma('buyer@example.com'), createLogger()).sendInvoiceEmail(input);

      expect(result).toEqual({ emailId: 'email-1' });
      expect(send).toHaveBeenCalledWith({
        from: 'Seller <seller@example.com>',
        to: 'buyer@example.com',
        subject: 'Faktura FV/1/2026 — Seller',
        html: '<p>W załączniku przesyłamy fakturę <strong>FV/1/2026</strong>.</p>',
        attachments: [{ filename: 'faktura-FV-1-2026.pdf', content: Buffer.from('pdf').toString('base64') }],
      });
    });

    it('rejects when the contractor has no e-mail address', async () => {
      vi.stubEnv('RESEND_API_KEY', 'test-key');

      const result = new InvoiceEmailService(createPrisma(null), createLogger()).sendInvoiceEmail(input);

      await expect(result).rejects.toMatchObject({ code: 'CONTRACTOR_EMAIL_MISSING', statusCode: 409, isCodeHidden: true });
      expect(send).not.toHaveBeenCalled();
    });

    it('reports a delivery failure', async () => {
      vi.stubEnv('RESEND_API_KEY', 'test-key');
      readFile.mockResolvedValue({ data: Buffer.from('pdf') });
      send.mockResolvedValue({ data: null, error: { message: 'rejected' } });

      const result = new InvoiceEmailService(createPrisma('buyer@example.com'), createLogger()).sendInvoiceEmail(input);

      await expect(result).rejects.toMatchObject({ code: 'EMAIL_DELIVERY_FAILED', statusCode: 502 });
    });
  });
});
