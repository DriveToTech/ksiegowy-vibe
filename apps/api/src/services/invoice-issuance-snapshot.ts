import type { Prisma } from '@prisma/client';
import { calculateInvoiceTotals, Fa3ContractError } from '@ksiegowy/fa3-xml';
import type { InvoiceData, InvoiceLineInput, InvoiceParty, VatRate } from '@ksiegowy/types';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';

export const invoiceIssuanceInclude = {
  lines: { orderBy: { position: 'asc' as const } },
  vatBreakdown: true,
  company: true,
  contractor: true,
  correctedInvoice: {
    select: {
      companyId: true,
      environment: true,
      invoiceNumber: true,
      issueDate: true,
    },
  },
} as const;

export type InvoiceForIssuance = Prisma.InvoiceGetPayload<{ include: typeof invoiceIssuanceInclude }>;

const toParty = (
  name: string,
  nip: string,
  addressLine1: string,
  addressLine2: string | null | undefined
): InvoiceParty => {
  if (addressLine2) {
    return { name, nip, addressLine1, addressLine2 };
  }
  return { name, nip, addressLine1 };
};

// FA(3) contract failures are server-side defects: they stay 500 but keep their message for the web client.
export const rethrowFa3ContractErrorAsInvoiceDomainError = (error: unknown): never => {
  if (!(error instanceof Fa3ContractError)) throw error;
  throw new InvoiceDomainError(
    error.code === 'INVOICE_TOTALS_MISMATCH' ? 'INVOICE_TOTALS_MISMATCH' : 'INVOICE_XML_INVALID',
    error.message,
    { cause: error },
  );
};

const ensureSnapshotValue = (value: string | null, fieldName: string): string => {
  if (!value) throw new InvoiceDomainError('INVOICE_SNAPSHOT_INCOMPLETE', `Issued invoice snapshot is missing ${fieldName}`);
  return value;
};

export const buildInvoiceDataFromSnapshot = (
  invoice: InvoiceForIssuance,
): { invoiceData: InvoiceData; totals: ReturnType<typeof calculateInvoiceTotals>['totals'] } => {
  const invoiceNumber = ensureSnapshotValue(invoice.invoiceNumber, 'invoice number');
  const seller = toParty(
    ensureSnapshotValue(invoice.sellerName, 'seller name'),
    ensureSnapshotValue(invoice.sellerNip, 'seller NIP'),
    ensureSnapshotValue(invoice.sellerAddress1, 'seller address'),
    invoice.sellerAddress2,
  );
  const buyer = toParty(
    ensureSnapshotValue(invoice.buyerName, 'buyer name'),
    invoice.buyerNip ?? '',
    invoice.buyerAddress1 ?? '',
    invoice.buyerAddress2,
  );
  const invoiceLines: InvoiceLineInput[] = invoice.lines.map((line) => ({
    description: line.name,
    quantity: line.quantity.toString(),
    unit: line.unit ?? 'szt',
    unitNetPrice: line.unitNetPrice.toString(),
    vatRate: line.vatRate as VatRate,
  }));

  const isKor = invoice.invoiceType === 'KOR';
  if (isKor && !invoice.correctedKsefRef) {
    throw new InvoiceDomainError('KOR_REFERENCE_MISSING', 'KOR invoice is missing correctedKsefRef (original KSeF reference)');
  }

  if (isKor && (
    !invoice.correctedInvoice ||
    invoice.correctedInvoice.companyId !== invoice.companyId ||
    invoice.correctedInvoice.environment !== invoice.environment ||
    !invoice.correctedInvoice.invoiceNumber
  )) {
    throw new InvoiceDomainError('KOR_REFERENCE_MISSING', 'Original invoice is missing or belongs to another environment');
  }

  const invoiceDataForCalculation: InvoiceData = {
    invoiceNumber,
    issueDate: invoice.issueDate.toISOString().slice(0, 10),
    ...(invoice.saleDate ? { saleDate: invoice.saleDate.toISOString().slice(0, 10) } : {}),
    invoiceType: isKor ? 'KOR' : 'VAT',
    currency: 'PLN',
    seller,
    buyer,
    ...(invoice.paymentMethod === 'BANK_TRANSFER'
      ? { paymentMethod: 'bank_transfer' as const }
      : { paymentMethod: 'cash' as const }),
    ...(invoice.paymentDueDate ? { paymentDueDate: invoice.paymentDueDate.toISOString().slice(0, 10) } : {}),
    ...(invoice.sellerAccount ? { paymentBankAccount: invoice.sellerAccount } : {}),
    ...(isKor && invoice.correctedInvoice ? {
      correction: {
        originalInvoiceNumber: invoice.correctedInvoice.invoiceNumber!,
        originalIssueDate: invoice.correctedInvoice.issueDate.toISOString().slice(0, 10),
        originalKsefReferenceNumber: invoice.correctedKsefRef!,
        ...(invoice.correctionReason ? { reason: invoice.correctionReason } : {}),
        ...(invoice.correctionImpactType
          ? { impactType: invoice.correctionImpactType as '1' | '2' | '3' }
          : {}),
      },
    } : {}),
    ...(invoice.notes ? { notes: invoice.notes } : {}),
    lines: invoiceLines,
    totalNet: '0',
    totalVat: '0',
    totalGross: '0',
  };

  let totals: ReturnType<typeof calculateInvoiceTotals>['totals'];
  try {
    totals = calculateInvoiceTotals(invoiceDataForCalculation).totals;
  } catch (error) {
    return rethrowFa3ContractErrorAsInvoiceDomainError(error);
  }

  return {
    invoiceData: {
      ...invoiceDataForCalculation,
      totalNet: totals.net,
      totalVat: totals.vat,
      totalGross: totals.gross,
    },
    totals,
  };
};
