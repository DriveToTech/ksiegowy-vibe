import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { KsefClientError } from '@ksiegowy/ksef-client';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { summarizeKsefClientError } from '../lib/ksef-client-error-summary.js';
import { buildInvoiceKsefStateInclude, resolveInvoiceKsefState } from './invoice-detail-query.js';
import { assertInvoiceEnvironmentAccess } from './invoice-environment-access.js';
import {
  IssuedInvoiceXmlUnavailableError,
  KsefSubmissionConflictError,
  submitInvoiceToKsef,
} from './invoice-ksef-submission.service.js';
import {
  attachKsefSubmissionReferences,
  KsefManualReconciliationRequiredError,
  pollKsefSubmissionStatus,
} from './ksef-submission-status.service.js';

export interface KsefInvoiceInput {
  companyId: string;
  invoiceId: string;
  environment: KsefEnvironment;
  encryptionKey: string;
}

export class InvoiceKsefLifecycleService {
  public constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: FastifyBaseLogger,
  ) {}

  /** Submits the stored, checksum-verified XML archived at issuance; it never rebuilds the document. */
  public async submitInvoice({ companyId, invoiceId, environment, encryptionKey }: KsefInvoiceInput) {
    const invoice = assertInvoiceEnvironmentAccess(
      await this.prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: { ksefStates: buildInvoiceKsefStateInclude(environment) }
      }),
      companyId,
      environment,
    );

    if (invoice.status !== 'ISSUED') {
      throw new InvoiceDomainError(
        'INVOICE_NOT_ISSUED',
        `Invoice must be ISSUED before submitting to KSeF (current status: ${invoice.status})`,
        { isCodeHidden: true },
      );
    }

    const invoiceKsefState = resolveInvoiceKsefState(invoice);

    if (invoiceKsefState.status !== 'NOT_SENT') {
      throw new InvoiceDomainError(
        'INVOICE_ALREADY_SUBMITTED_TO_KSEF',
        `Invoice was already submitted to KSeF (current KSeF status: ${invoiceKsefState.status})`,
        { isCodeHidden: true },
      );
    }

    if (!invoice.invoiceNumber) {
      throw new InvoiceDomainError('INVOICE_NOT_ISSUED', 'Invoice has no invoice number assigned', { isCodeHidden: true });
    }

    return submitInvoiceToKsef(this.prisma, invoiceId, companyId, encryptionKey, environment).catch((error: unknown) => {
      this.logger.error(
        { invoiceId, companyId, err: error, cause: error instanceof Error ? error.cause : undefined },
        'KSeF submission failed'
      );
      if (error instanceof KsefSubmissionConflictError || error instanceof IssuedInvoiceXmlUnavailableError || error instanceof InvoiceDomainError) throw error;
      // Only the sanitized KSeF summary reaches the client; Prisma, filesystem and crypto text stays in the log.
      throw new InvoiceDomainError(
        'KSEF_SUBMISSION_FAILED',
        error instanceof KsefClientError ? `KSeF submission failed: ${summarizeKsefClientError(error)}` : 'KSeF submission failed',
        { cause: error },
      );
    });
  }

  /**
   * Stores KSeF references found by an operator after an interrupted submit,
   * then polls the status. It never sends the invoice again.
   */
  public async reconcileSubmission({ companyId, invoiceId, environment, encryptionKey, sessionReferenceNumber, referenceNumber }: KsefInvoiceInput & {
    sessionReferenceNumber: string;
    referenceNumber: string;
  }) {
    try {
      const submissionId = await attachKsefSubmissionReferences(
        this.prisma,
        invoiceId,
        companyId,
        environment,
        sessionReferenceNumber,
        referenceNumber,
      );
      return await pollKsefSubmissionStatus(this.prisma, submissionId, companyId, encryptionKey);
    } catch (error: unknown) {
      this.logger.error({ invoiceId, companyId, error }, 'Manual KSeF reconciliation failed');
      if (error instanceof KsefManualReconciliationRequiredError || error instanceof InvoiceDomainError) throw error;
      throw new InvoiceDomainError(
        'KSEF_RECONCILIATION_FAILED',
        error instanceof KsefClientError ? `KSeF reconciliation failed: ${summarizeKsefClientError(error)}` : 'KSeF reconciliation failed',
        { cause: error },
      );
    }
  }

  /** Polls KSeF for the status of the latest submission of the invoice. */
  public async pollLatestSubmission({ companyId, invoiceId, environment, encryptionKey }: KsefInvoiceInput) {
    const latestSubmission = await this.prisma.ksefSubmission.findFirst({
      where: { invoiceId, companyId, environment },
      orderBy: { attemptNumber: 'desc' }
    });

    if (!latestSubmission) {
      throw new InvoiceDomainError('KSEF_SUBMISSION_NOT_FOUND', 'No KSeF submission found for this invoice', { isCodeHidden: true });
    }

    return pollKsefSubmissionStatus(this.prisma, latestSubmission.id, companyId, encryptionKey).catch((error: unknown) => {
      this.logger.error({ invoiceId, submissionId: latestSubmission.id, err: error }, 'KSeF poll failed');
      if (error instanceof KsefManualReconciliationRequiredError || error instanceof InvoiceDomainError) throw error;
      throw new InvoiceDomainError(
        'KSEF_STATUS_POLL_FAILED',
        error instanceof KsefClientError ? `KSeF status poll failed: ${summarizeKsefClientError(error)}` : 'KSeF status poll failed',
        { cause: error },
      );
    });
  }
}
