import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { assertInvoiceEnvironmentAccess } from './invoice-environment-access.js';
import { readFile } from './storage/local-fs.js';

export class InvoiceDocumentService {
  public constructor(private readonly prisma: PrismaClient) {}

  /** The newest stored PDF or FA(3) XML of an invoice, with its download file name. */
  public async readDocument({ companyId, invoiceId, environment, extension }: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
    extension: 'pdf' | 'xml';
  }): Promise<{ data: Buffer; fileName: string }> {
    const label = extension.toUpperCase();

    assertInvoiceEnvironmentAccess(
      await this.prisma.invoice.findUnique({
        where: { id: invoiceId },
        select: { companyId: true, environment: true }
      }),
      companyId,
      environment,
    );

    const fileRecord = await this.prisma.fileRecord.findFirst({
      where: { invoiceId, companyId, type: `outgoing_${extension}` },
      orderBy: { createdAt: 'desc' }
    });

    if (!fileRecord) {
      throw new InvoiceDomainError('INVOICE_DOCUMENT_NOT_FOUND', `${label} not found for this invoice`, { isCodeHidden: true });
    }

    const { data } = await readFile(this.prisma, fileRecord.id, companyId, environment).catch((error: unknown) => {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404) {
        throw new InvoiceDomainError('INVOICE_DOCUMENT_NOT_FOUND', `${label} file missing from storage`, { isCodeHidden: true });
      }
      if (statusCode === 403) {
        throw new InvoiceDomainError('INVOICE_DOCUMENT_ACCESS_DENIED', 'Access denied', { isCodeHidden: true });
      }
      throw error;
    });

    const invoiceNumber = await this.prisma.invoice
      .findUnique({ where: { id: invoiceId }, select: { invoiceNumber: true } })
      .then((invoice) => invoice?.invoiceNumber ?? invoiceId);

    return { data, fileName: `faktura-${invoiceNumber.replace(/[/\\]/g, '-')}.${extension}` };
  }
}
