import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { Resend } from 'resend';
import { InvoiceDomainError, type InvoiceDomainErrorCode } from '../lib/invoice-domain-error.js';
import { buildInvoiceEmailContent } from './invoice-email.template.js';
import { readFile } from './storage/local-fs.js';

export interface SendInvoiceEmailInput {
  companyId: string;
  invoiceId: string;
  environment: KsefEnvironment;
}

/** The send-email response has never carried an error code, so these failures keep it private. */
const emailError = (code: InvoiceDomainErrorCode, message: string) =>
  new InvoiceDomainError(code, message, { isCodeHidden: true });

export class InvoiceEmailService {
  public constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: FastifyBaseLogger,
  ) {}

  /** Sends the invoice PDF to the buyer's e-mail address via Resend. */
  public async sendInvoiceEmail({ companyId, invoiceId, environment }: SendInvoiceEmailInput): Promise<{ emailId: string }> {
    const resendApiKey = process.env['RESEND_API_KEY'];
    if (!resendApiKey) {
      throw emailError('EMAIL_DELIVERY_NOT_CONFIGURED', 'RESEND_API_KEY is not configured — email sending is disabled');
    }

    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { company: true },
    });
    if (!invoice || invoice.companyId !== companyId || invoice.environment !== environment) {
      throw emailError('INVOICE_NOT_FOUND', 'Invoice not found');
    }
    if (!invoice.invoiceNumber) {
      throw emailError('INVOICE_NOT_ISSUED', 'Invoice has not been issued yet');
    }

    const contractor = invoice.contractorId
      ? await this.prisma.contractor.findUnique({ where: { id: invoice.contractorId }, select: { email: true, name: true } })
      : null;
    if (!contractor?.email) {
      throw emailError('CONTRACTOR_EMAIL_MISSING', 'Contractor has no email address configured');
    }

    const pdfRecord = await this.prisma.fileRecord.findFirst({
      where: { invoiceId, companyId, type: 'outgoing_pdf' },
      orderBy: { createdAt: 'desc' },
    });
    if (!pdfRecord) {
      throw emailError('INVOICE_PDF_NOT_FOUND', 'PDF not found — issue the invoice first');
    }

    const fileData = await readFile(this.prisma, pdfRecord.id, companyId, environment).catch(() => null);
    if (!fileData) {
      throw emailError('INVOICE_PDF_FILE_MISSING', 'PDF file missing from storage');
    }

    const { subject, html, attachmentFileName } = buildInvoiceEmailContent(invoice.invoiceNumber, invoice.company.name);
    const { data, error } = await new Resend(resendApiKey).emails.send({
      from: invoice.company.email
        ? `${invoice.company.name} <${invoice.company.email}>`
        : `noreply@${invoice.company.nip}.ksiegowy`,
      to: contractor.email,
      subject,
      html,
      attachments: [{ filename: attachmentFileName, content: fileData.data.toString('base64') }],
    });

    if (error) {
      this.logger.error({ invoiceId, error }, 'Resend email failed');
      throw emailError('EMAIL_DELIVERY_FAILED', 'Email delivery failed');
    }

    this.logger.info({ invoiceId, emailId: data?.id, to: contractor.email }, 'Invoice email sent');

    return { emailId: data?.id ?? '' };
  }
}
