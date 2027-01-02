import type { IncomingInvoiceStatus, KsefEnvironment, Prisma } from '@prisma/client';
import type { IncomingInvoiceDetail, UploadedIncomingInvoice } from '@ksiegowy/types';
import type { incomingInvoiceDetailInclude } from '../../services/incoming-invoice-access.js';

export const serializeListItem = (invoice: {
  id: string; companyId: string; environment: KsefEnvironment; contractorId: string | null;
  status: IncomingInvoiceStatus; sellerName: string | null; sellerNip: string | null;
  invoiceNumber: string | null; issueDate: Date | null; totalGross: { toString(): string } | null;
  currency: string | null; ocrError: string | null; ksefReference: string | null;
  ksefEnvironment: KsefEnvironment | null;
  createdAt: Date; updatedAt: Date;
  contractor: { id: string; name: string; nip: string | null } | null;
}): UploadedIncomingInvoice => ({
  id: invoice.id, companyId: invoice.companyId, environment: invoice.environment, contractorId: invoice.contractorId,
  status: invoice.status, sellerName: invoice.sellerName, sellerNip: invoice.sellerNip,
  invoiceNumber: invoice.invoiceNumber,
  issueDate: invoice.issueDate ? invoice.issueDate.toISOString().slice(0, 10) : null,
  totalGross: invoice.totalGross ? invoice.totalGross.toString() : null,
  currency: invoice.currency, ocrError: invoice.ocrError, ksefReference: invoice.ksefReference,
  ksefEnvironment: invoice.ksefEnvironment,
  createdAt: invoice.createdAt.toISOString(), updatedAt: invoice.updatedAt.toISOString(),
  contractor: invoice.contractor,
});

export const serializeDetail = (invoice: Prisma.IncomingInvoiceGetPayload<{ include: typeof incomingInvoiceDetailInclude }>): IncomingInvoiceDetail => ({
  id: invoice.id, companyId: invoice.companyId, environment: invoice.environment, contractorId: invoice.contractorId, status: invoice.status,
  sellerName: invoice.sellerName, sellerNip: invoice.sellerNip, sellerAddress: invoice.sellerAddress,
  buyerName: invoice.buyerName, buyerNip: invoice.buyerNip, invoiceNumber: invoice.invoiceNumber,
  issueDate: invoice.issueDate ? invoice.issueDate.toISOString().slice(0, 10) : null,
  saleDate: invoice.saleDate ? invoice.saleDate.toISOString().slice(0, 10) : null,
  totalNet: invoice.totalNet ? invoice.totalNet.toString() : null,
  totalVat: invoice.totalVat ? invoice.totalVat.toString() : null,
  totalGross: invoice.totalGross ? invoice.totalGross.toString() : null,
  currency: invoice.currency, paymentMethod: invoice.paymentMethod,
  dueDate: invoice.dueDate ? invoice.dueDate.toISOString().slice(0, 10) : null,
  bankAccount: invoice.bankAccount, notes: invoice.notes,
  ocrConfidence: invoice.ocrConfidence, ocrModel: invoice.ocrModel, ocrError: invoice.ocrError,
  ksefReference: invoice.ksefReference, ksefEnvironment: invoice.ksefEnvironment,
  confirmedAt: invoice.confirmedAt ? invoice.confirmedAt.toISOString() : null,
  createdAt: invoice.createdAt.toISOString(), updatedAt: invoice.updatedAt.toISOString(),
  contractor: invoice.contractor,
  fileRecords: invoice.fileRecords.map((fileRecord) => ({
    ...fileRecord, createdAt: fileRecord.createdAt.toISOString(),
  })),
});
