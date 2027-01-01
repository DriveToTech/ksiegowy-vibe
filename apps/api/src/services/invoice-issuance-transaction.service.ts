import type { KsefEnvironment, Prisma, PrismaClient } from '@prisma/client';
import { buildFa3Xml, validateFa3XmlAgainstXsd } from '@ksiegowy/fa3-xml';
import { generateInvoicePdf } from '@ksiegowy/pdf-templates';
import { isValidNip } from '@ksiegowy/shared-utils';
import crypto from 'node:crypto';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import {
  buildInvoiceDataFromSnapshot,
  invoiceIssuanceInclude,
  rethrowFa3ContractErrorAsInvoiceDomainError,
  type InvoiceForIssuance,
} from './invoice-issuance-snapshot.js';
import { assignNextInvoiceNumber } from './invoice-numbering.service.js';
import { readAndVerifyStoredFile } from './storage/local-fs.js';

type InvoiceIssuanceReservation = InvoiceForIssuance | { recovery: 'STALE_RESET' };

const ISSUING_STALE_AFTER_MILLISECONDS = 5 * 60 * 1000;

/**
 * Invoice status semantics during issuance:
 * - DRAFT is editable and may have no invoice number.
 * - ISSUING owns its reserved invoice number while PDF/XML are generated.
 * - ISSUED is allowed only after both database records and filesystem bytes
 *   pass checksum validation.
 *
 * A stale ISSUING row is recovered only when it has no complete valid artifact
 * pair. It returns to DRAFT while keeping its reserved number, so the next
 * attempt retries deterministically without consuming another number.
 */
const hasCompleteValidIssuanceArtifacts = async (
  transactionClient: Prisma.TransactionClient,
  invoiceId: string,
  companyId: string,
): Promise<boolean> => {
  const artifactRecords = await transactionClient.fileRecord.findMany({
    where: {
      companyId,
      invoiceId,
      type: { in: ['outgoing_pdf', 'outgoing_xml'] },
    },
    select: { type: true, path: true, checksum: true, sizeBytes: true },
  });

  const validArtifacts = await Promise.all(
    ['outgoing_pdf', 'outgoing_xml'].map(async (artifactType) => {
      const matchingRecords = artifactRecords.filter((record) => record.type === artifactType);
      const validityResults = await Promise.all(
        matchingRecords.map((record) => readAndVerifyStoredFile(record)
          .then(() => true)
          .catch(() => false)),
      );

      return validityResults.some(Boolean);
    }),
  );

  return validArtifacts.every(Boolean);
};

export interface IssuedInvoiceResult {
  invoice: InvoiceForIssuance;
  pdfBuffer: Buffer;
  xmlString: string;
  pdfChecksum: string;
  xmlChecksum: string;
}

/**
 * Reserves a draft for issuance in a short transaction, then generates the
 * immutable artifacts outside the transaction. The invoice remains ISSUING
 * until finalizeInvoiceIssuance verifies both stored artifacts.
 */
export const issueInvoice = async (
  prisma: PrismaClient,
  invoiceId: string,
  companyId: string,
  environment: KsefEnvironment,
): Promise<IssuedInvoiceResult> => {
  const reservedInvoice = await prisma.$transaction(async (transactionClient): Promise<InvoiceIssuanceReservation> => {
    const lockedInvoice = await transactionClient.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM "Invoice"
      WHERE id = ${invoiceId}
        AND "companyId" = ${companyId}
        AND environment = ${environment}::"KsefEnvironment"
      FOR UPDATE
    `;

    if (lockedInvoice.length === 0) {
      throw new InvoiceDomainError('INVOICE_NOT_FOUND', `Invoice ${invoiceId} not found for company ${companyId}`);
    }

    const invoice = await transactionClient.invoice.findUnique({
      where: { id: invoiceId, companyId },
      include: invoiceIssuanceInclude,
    });

    if (!invoice) throw new InvoiceDomainError('INVOICE_NOT_FOUND', `Invoice ${invoiceId} not found for company ${companyId}`);
    if (invoice.status === 'ISSUED') {
      throw new InvoiceDomainError('INVOICE_NOT_DRAFT', `Invoice ${invoiceId} is already ISSUED; use its stored artifacts`);
    }

    let canRetryStaleIssuingInvoice = false;
    if (invoice.status === 'ISSUING') {
      const issuingStartedAt = invoice.issuingStartedAt ?? invoice.updatedAt;
      const isStale = Date.now() - issuingStartedAt.getTime() >= ISSUING_STALE_AFTER_MILLISECONDS;

      if (!isStale) {
        throw new InvoiceDomainError('INVOICE_ISSUANCE_IN_PROGRESS', `Invoice ${invoiceId} issuance is already in progress`);
      }

      const hasValidArtifacts = await hasCompleteValidIssuanceArtifacts(
        transactionClient,
        invoiceId,
        companyId,
      );

      if (!hasValidArtifacts) {
        await transactionClient.invoice.update({
          where: { id: invoiceId },
          data: { status: 'DRAFT', issuedAt: null, issuingStartedAt: null },
        });

        return { recovery: 'STALE_RESET' };
      }

      canRetryStaleIssuingInvoice = true;
    }

    if (invoice.status !== 'DRAFT' && !canRetryStaleIssuingInvoice) {
      throw new InvoiceDomainError('INVOICE_NOT_DRAFT', `Invoice ${invoiceId} is not in DRAFT status (current: ${invoice.status})`);
    }
    if (invoice.lines.length === 0) throw new InvoiceDomainError('INVOICE_MISSING_LINES', 'Invoice must have at least one line item');
    if (!invoice.contractor) throw new InvoiceDomainError('INVOICE_MISSING_CONTRACTOR', 'Invoice must have a contractor before issuing');
    // Trust boundary: legacy or imported Polish contractors may carry a NIP that fails the checksum; foreign tax ids have no NIP checksum.
    if (invoice.contractor.countryCode === 'PL' && invoice.contractor.nip && !isValidNip(invoice.contractor.nip)) throw new InvoiceDomainError('INVOICE_BUYER_NIP_INVALID', 'Invalid buyer NIP');

    const isKor = invoice.invoiceType === 'KOR';
    if (isKor && !invoice.correctedInvoiceId) throw new InvoiceDomainError('KOR_REFERENCE_MISSING', 'KOR invoice is missing correctedInvoiceId');
    if (isKor && !invoice.correctedKsefRef) {
      throw new InvoiceDomainError('KOR_REFERENCE_MISSING', 'KOR invoice is missing correctedKsefRef (original KSeF reference)');
    }
    if (isKor && (
      !invoice.correctedInvoice ||
      invoice.correctedInvoice.companyId !== companyId ||
      invoice.correctedInvoice.environment !== environment ||
      !invoice.correctedInvoice.invoiceNumber
    )) {
      throw new InvoiceDomainError('KOR_REFERENCE_MISSING', 'Original invoice is missing or belongs to another environment');
    }

    // A recovered DRAFT keeps the number reserved by its earlier ISSUING run.
    const invoiceNumber = invoice.invoiceNumber ?? await assignNextInvoiceNumber(
      transactionClient,
      companyId,
      invoice.issueDate,
      isKor ? 'KOR' : 'VAT',
      isKor ? null : (invoice.company.invoiceNumberPattern ?? null),
      invoice.contractor.nip ?? null,
    );

    return transactionClient.invoice.update({
      where: { id: invoiceId },
      data: {
        invoiceNumber,
        status: 'ISSUING',
        issuingStartedAt: new Date(),
        sellerName: invoice.company.name,
        sellerNip: invoice.company.nip,
        sellerAddress1: invoice.company.addressLine1,
        sellerAddress2: invoice.company.addressLine2 ?? null,
        sellerEmail: invoice.company.email ?? null,
        sellerPhone: invoice.company.phone ?? null,
        sellerBank: invoice.company.bankName ?? null,
        sellerAccount: invoice.company.bankAccount ?? null,
        buyerName: invoice.contractor.name,
        buyerNip: invoice.contractor.nip ?? null,
        buyerAddress1: invoice.contractor.addressLine1 ?? null,
        buyerAddress2: invoice.contractor.addressLine2 ?? null,
        buyerCountry: invoice.contractor.countryCode,
      },
      include: invoiceIssuanceInclude,
    });
  });

  if ('recovery' in reservedInvoice) {
    throw new InvoiceDomainError('INVOICE_ISSUANCE_STALE', `Invoice ${invoiceId} issuance was stale and reset to DRAFT; retry issuance`);
  }

  const { invoiceData, totals } = buildInvoiceDataFromSnapshot(reservedInvoice);
  const invoiceWithTotals = await prisma.invoice.update({
    where: { id: invoiceId },
    data: {
      totalNet: totals.net,
      totalVat: totals.vat,
      totalGross: totals.gross,
    },
    include: invoiceIssuanceInclude,
  });

  let xmlString: string;
  try {
    xmlString = buildFa3Xml(invoiceData);
  } catch (error) {
    return rethrowFa3ContractErrorAsInvoiceDomainError(error);
  }
  const validationResult = await validateFa3XmlAgainstXsd(xmlString);
  if (!validationResult.valid) {
    throw new InvoiceDomainError('INVOICE_XML_INVALID', `FA(3) XML validation failed: ${validationResult.errors.join('; ')}`);
  }

  const pdfBuffer = await generateInvoicePdf(invoiceData);
  const pdfChecksum = crypto.createHash('sha256').update(pdfBuffer).digest('hex');
  const xmlChecksum = crypto.createHash('sha256').update(xmlString).digest('hex');

  return { invoice: invoiceWithTotals, pdfBuffer, xmlString, pdfChecksum, xmlChecksum };
};

export const finalizeInvoiceIssuance = async (
  prisma: PrismaClient,
  invoiceId: string,
  companyId: string,
  environment: KsefEnvironment,
  pdfChecksum: string,
  xmlChecksum: string,
): Promise<InvoiceForIssuance> => prisma.$transaction(async (transactionClient) => {
  const lockedInvoice = await transactionClient.$queryRaw<Array<{ id: string; status: string }>>`
    SELECT id, status
    FROM "Invoice"
    WHERE id = ${invoiceId}
      AND "companyId" = ${companyId}
      AND environment = ${environment}::"KsefEnvironment"
      FOR UPDATE
  `;

  if (lockedInvoice.length === 0) throw new InvoiceDomainError('INVOICE_NOT_FOUND', `Invoice ${invoiceId} not found for company ${companyId}`);

  if (lockedInvoice[0]!.status !== 'ISSUING' && lockedInvoice[0]!.status !== 'ISSUED') {
    throw new InvoiceDomainError('INVOICE_NOT_DRAFT', `Invoice ${invoiceId} is not ready to finalize (current status: ${lockedInvoice[0]!.status})`);
  }

  const matchingFiles = await transactionClient.fileRecord.findMany({
    where: {
      companyId,
      invoiceId,
      type: { in: ['outgoing_pdf', 'outgoing_xml'] },
      checksum: { in: [pdfChecksum, xmlChecksum] },
    },
    select: { type: true, path: true, checksum: true, sizeBytes: true },
  });
  const validFiles = await Promise.all(
    matchingFiles.map(async (file) => readAndVerifyStoredFile(file)
      .then(() => file)
      .catch(() => null)),
  );
  const hasPdf = validFiles.some((file) => file?.type === 'outgoing_pdf' && file.checksum === pdfChecksum);
  const hasXml = validFiles.some((file) => file?.type === 'outgoing_xml' && file.checksum === xmlChecksum);

  if (!hasPdf || !hasXml) {
    throw new InvoiceDomainError('INVOICE_ISSUANCE_ARTIFACTS_MISSING', 'Invoice artifacts are not both persisted; invoice remains ISSUING');
  }

  if (lockedInvoice[0]!.status === 'ISSUED') {
    const issuedInvoice = await transactionClient.invoice.findUnique({
      where: { id: invoiceId },
      include: invoiceIssuanceInclude,
    });
    if (!issuedInvoice) throw new InvoiceDomainError('INVOICE_NOT_FOUND', `Invoice ${invoiceId} not found for company ${companyId}`);
    return issuedInvoice;
  }

  return transactionClient.invoice.update({
    where: { id: invoiceId },
    data: { status: 'ISSUED', issuedAt: new Date(), issuingStartedAt: null },
    include: invoiceIssuanceInclude,
  });
});
