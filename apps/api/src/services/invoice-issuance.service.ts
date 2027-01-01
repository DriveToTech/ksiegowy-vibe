import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { triggerCompanyBackupAfterInvoiceIssued } from './backup/company-backup-policy.js';
import { buildInvoiceDetailInclude } from './invoice-detail-query.js';
import { assertInvoiceEnvironmentAccess } from './invoice-environment-access.js';
import { finalizeInvoiceIssuance, issueInvoice } from './invoice-issuance-transaction.service.js';
import { readFile, saveFile } from './storage/local-fs.js';

export interface IssueInvoiceInput {
  companyId: string;
  invoiceId: string;
  environment: KsefEnvironment;
}

export class InvoiceIssuanceService {
  public constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: FastifyBaseLogger,
    private readonly storageBase: string,
  ) {}

  /**
   * Issues a DRAFT invoice and persists its PDF and XML before the final status.
   * For an already ISSUED invoice it returns the stored one, provided both files are readable.
   */
  public async issueInvoice({ companyId, invoiceId, environment }: IssueInvoiceInput) {
    const invoiceBeforeIssue = assertInvoiceEnvironmentAccess(
      await this.prisma.invoice.findUnique({
        where: { id: invoiceId },
        select: { companyId: true, environment: true, status: true }
      }),
      companyId,
      environment,
    );

    if (invoiceBeforeIssue.status === 'ISSUED') {
      await this.assertStoredArtifactsReadable({ companyId, invoiceId, environment });
      return this.readIssuedInvoice(invoiceId, environment);
    }

    // Typed InvoiceDomainError values bubble to the global error handler.
    const result = await issueInvoice(this.prisma, invoiceId, companyId, environment);

    const { invoice, pdfBuffer, xmlString, pdfChecksum, xmlChecksum } = result;
    const issueDate = invoice.issueDate;

    // Persist PDF
    await saveFile(this.prisma, {
      companyId,
      invoiceId,
      type: 'outgoing_pdf',
      ext: 'pdf',
      environment,
      mimeType: 'application/pdf',
      data: pdfBuffer,
      storageBase: this.storageBase,
      date: issueDate
    });

    // Persist XML
    await saveFile(this.prisma, {
      companyId,
      invoiceId,
      type: 'outgoing_xml',
      ext: 'xml',
      environment,
      mimeType: 'application/xml',
      data: Buffer.from(xmlString, 'utf-8'),
      storageBase: this.storageBase,
      date: issueDate
    });

    await finalizeInvoiceIssuance(
      this.prisma,
      invoiceId,
      companyId,
      environment,
      pdfChecksum,
      xmlChecksum,
    );

    void triggerCompanyBackupAfterInvoiceIssued(
      this.prisma,
      this.logger,
      this.storageBase,
      companyId,
      invoiceId
    );

    this.logger.info({
      invoiceId,
      companyId,
      invoiceNumber: invoice.invoiceNumber,
      pdfChecksum,
      xmlChecksum
    }, 'Invoice issued and files persisted');

    return this.readIssuedInvoice(invoiceId, environment);
  }

  private async assertStoredArtifactsReadable({ companyId, invoiceId, environment }: IssueInvoiceInput): Promise<void> {
    const artifactsMissing = () => new InvoiceDomainError(
      'INVOICE_ISSUANCE_ARTIFACTS_MISSING',
      'Issued invoice artifacts are missing; manual artifact recovery is required',
      { isCodeHidden: true },
    );

    const storedArtifacts = await this.prisma.fileRecord.findMany({
      where: {
        invoiceId,
        companyId,
        type: { in: ['outgoing_pdf', 'outgoing_xml'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    const storedPdf = storedArtifacts.find((file) => file.type === 'outgoing_pdf');
    const storedXml = storedArtifacts.find((file) => file.type === 'outgoing_xml');

    if (!storedPdf || !storedXml) throw artifactsMissing();

    await Promise.all([
      readFile(this.prisma, storedPdf.id, companyId, environment),
      readFile(this.prisma, storedXml.id, companyId, environment),
    ]).catch(() => {
      throw artifactsMissing();
    });
  }

  private async readIssuedInvoice(invoiceId: string, environment: KsefEnvironment) {
    const issuedInvoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: buildInvoiceDetailInclude(environment)
    });

    if (!issuedInvoice) {
      throw new InvoiceDomainError('INVOICE_NOT_FOUND', 'Invoice not found after issuing', { isCodeHidden: true });
    }

    return issuedInvoice;
  }
}
