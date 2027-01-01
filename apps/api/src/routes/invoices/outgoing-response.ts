import type { InvoiceStatus, InvoiceType, KsefEnvironment, PaymentMethod } from '@prisma/client';
import type { InvoiceDetail, InvoiceSummary, KsefStatus } from '@ksiegowy/types';
import type { DatabaseInvoiceCorrectionMode } from '../../services/invoice-correction.service.js';
import { resolveInvoiceKsefState } from '../../services/invoice-detail-query.js';

const toKsefStatusApi = (dbStatus: string): KsefStatus => {
  if (dbStatus === 'ACCEPTED') return 'accepted';
  if (dbStatus === 'REJECTED') return 'rejected';
  if (dbStatus === 'SUBMITTED' || dbStatus === 'QUEUED' || dbStatus === 'OFFLINE_QUEUED') return 'pending';
  return 'not_submitted';
};

export const serializeInvoice = (invoice: {
  id: string;
  companyId: string;
  environment: KsefEnvironment;
  contractorId: string | null;
  invoiceNumber: string | null;
  status: InvoiceStatus;
  invoiceType: InvoiceType;
  issueDate: Date;
  saleDate: Date | null;
  placeOfIssue: string;
  sellerName: string | null;
  sellerNip: string | null;
  buyerName: string | null;
  buyerNip: string | null;
  totalNet: { toString(): string };
  totalVat: { toString(): string };
  totalGross: { toString(): string };
  paymentReceived: { toString(): string };
  paymentMethod: PaymentMethod;
  paymentDueDate: Date | null;
  currency: string;
  notes: string | null;
  correctedInvoiceNumber?: string | null;
  correctionMode?: DatabaseInvoiceCorrectionMode | null;
  correctionReason: string | null;
  correctionImpactType: string | null;
  correctedInvoice?: { id: string; invoiceNumber: string | null; issueDate: Date; ksefReference: string | null; ksefStates?: Array<{ status: string; ksefReference: string | null }> } | null;
  ksefStates?: Array<{ status: string; ksefReference: string | null }>;
  issuedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  lines: Array<{
    id: string;
    position: number;
    name: string;
    unit: string | null;
    quantity: { toString(): string };
    unitNetPrice: { toString(): string };
    vatRate: string;
    netValue: { toString(): string };
    vatValue: { toString(): string };
    grossValue: { toString(): string };
  }>;
  vatBreakdown: Array<{
    id: string;
    vatRate: string;
    netAmount: { toString(): string };
    vatAmount: { toString(): string };
  }>;
}): InvoiceDetail => {
  const invoiceKsefState = resolveInvoiceKsefState(invoice);

  return {
    id: invoice.id,
    companyId: invoice.companyId,
    environment: invoice.environment,
    contractorId: invoice.contractorId,
    invoiceNumber: invoice.invoiceNumber,
    status: invoice.status,
    invoiceType: invoice.invoiceType,
    issueDate: invoice.issueDate.toISOString().slice(0, 10),
    saleDate: invoice.saleDate ? invoice.saleDate.toISOString().slice(0, 10) : null,
    placeOfIssue: invoice.placeOfIssue,
    sellerName: invoice.sellerName,
    sellerNip: invoice.sellerNip,
    buyerName: invoice.buyerName,
    buyerNip: invoice.buyerNip,
    totalNet: invoice.totalNet.toString(),
    totalVat: invoice.totalVat.toString(),
    totalGross: invoice.totalGross.toString(),
    paymentReceived: invoice.paymentReceived.toString(),
    paymentMethod: invoice.paymentMethod,
    paymentDueDate: invoice.paymentDueDate ? invoice.paymentDueDate.toISOString().slice(0, 10) : null,
    currency: invoice.currency,
    notes: invoice.notes,
    correctedInvoiceNumber: invoice.correctedInvoiceNumber ?? null,
    correctionMode: invoice.correctionMode ?? null,
    correctionReason: invoice.correctionReason,
    correctionImpactType: invoice.correctionImpactType,
    correctedInvoice: invoice.correctedInvoice
      ? {
          id: invoice.correctedInvoice.id,
          invoiceNumber: invoice.correctedInvoice.invoiceNumber,
          issueDate: invoice.correctedInvoice.issueDate.toISOString().slice(0, 10),
          ksefReference: resolveInvoiceKsefState(invoice.correctedInvoice).ksefReference
        }
      : null,
    ksefStatus: toKsefStatusApi(invoiceKsefState.status),
    ksefReference: invoiceKsefState.ksefReference,
    issuedAt: invoice.issuedAt ? invoice.issuedAt.toISOString() : null,
    createdAt: invoice.createdAt.toISOString(),
    updatedAt: invoice.updatedAt.toISOString(),
    lines: invoice.lines.map((l) => ({
      id: l.id,
      position: l.position,
      name: l.name,
      unit: l.unit,
      quantity: l.quantity.toString(),
      unitNetPrice: l.unitNetPrice.toString(),
      vatRate: l.vatRate,
      netValue: l.netValue.toString(),
      vatValue: l.vatValue.toString(),
      grossValue: l.grossValue.toString()
    })),
    vatBreakdown: invoice.vatBreakdown.map((b) => ({
      id: b.id,
      vatRate: b.vatRate,
      netAmount: b.netAmount.toString(),
      vatAmount: b.vatAmount.toString()
    }))
  };
};

export const serializeInvoiceListItem = (invoice: {
  id: string;
  companyId: string;
  environment: KsefEnvironment;
  contractorId: string | null;
  invoiceNumber: string | null;
  status: InvoiceStatus;
  invoiceType: InvoiceType;
  issueDate: Date;
  totalNet: { toString(): string };
  totalVat: { toString(): string };
  totalGross: { toString(): string };
  currency: string;
  ksefStates?: Array<{ status: string; ksefReference: string | null }>;
  issuedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  contractor: { id: string; name: string; nip: string | null } | null;
}): InvoiceSummary => {
  const invoiceKsefState = resolveInvoiceKsefState(invoice);

  return {
    id: invoice.id,
    companyId: invoice.companyId,
    environment: invoice.environment,
    contractorId: invoice.contractorId,
    invoiceNumber: invoice.invoiceNumber,
    status: invoice.status,
    invoiceType: invoice.invoiceType,
    issueDate: invoice.issueDate.toISOString().slice(0, 10),
    totalNet: invoice.totalNet.toString(),
    totalVat: invoice.totalVat.toString(),
    totalGross: invoice.totalGross.toString(),
    currency: invoice.currency,
    ksefStatus: toKsefStatusApi(invoiceKsefState.status),
    issuedAt: invoice.issuedAt ? invoice.issuedAt.toISOString() : null,
    createdAt: invoice.createdAt.toISOString(),
    updatedAt: invoice.updatedAt.toISOString(),
    contractor: invoice.contractor
  };
};
