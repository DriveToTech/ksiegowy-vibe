import { z } from 'zod';

// Contracts for the /companies/:companyId/invoices endpoints and the dashboard, whose recent
// invoices are outgoing list items. Response schemas stay non-strict, see auth.ts.
const ksefEnvironmentSchema = z.enum(['TEST', 'PRODUCTION']);

export const invoiceStatusSchema = z.enum(['DRAFT', 'ISSUING', 'ISSUED', 'CANCELLED']);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;

export const outgoingInvoiceTypeSchema = z.enum(['VAT', 'KOR', 'ZAL', 'ROZ', 'UPR']);
export type OutgoingInvoiceType = z.infer<typeof outgoingInvoiceTypeSchema>;

export const ksefStatusSchema = z.enum(['not_submitted', 'pending', 'accepted', 'rejected']);
export type KsefStatus = z.infer<typeof ksefStatusSchema>;

export const paymentMethodSchema = z.enum(['BANK_TRANSFER', 'CASH', 'CARD', 'OTHER']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const invoiceCorrectionModeSchema = z.enum(['CANCELLATION', 'FORMAL']);
export type InvoiceCorrectionMode = z.infer<typeof invoiceCorrectionModeSchema>;

export const invoiceLineSchema = z.object({
  id: z.string(),
  position: z.number(),
  name: z.string(),
  unit: z.string().nullable(),
  quantity: z.string(),
  unitNetPrice: z.string(),
  // A free text column, so stored rows are not limited to the rates a request may send.
  vatRate: z.string(),
  netValue: z.string(),
  vatValue: z.string(),
  grossValue: z.string(),
});
export type InvoiceLine = z.infer<typeof invoiceLineSchema>;

export const vatBreakdownEntrySchema = z.object({
  id: z.string(),
  vatRate: z.string(),
  netAmount: z.string(),
  vatAmount: z.string(),
});
export type VatBreakdownEntry = z.infer<typeof vatBreakdownEntrySchema>;

export const invoiceSummarySchema = z.object({
  id: z.string(),
  companyId: z.string(),
  environment: ksefEnvironmentSchema,
  contractorId: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  status: invoiceStatusSchema,
  invoiceType: outgoingInvoiceTypeSchema,
  issueDate: z.string(),
  totalNet: z.string(),
  totalVat: z.string(),
  totalGross: z.string(),
  currency: z.string(),
  ksefStatus: ksefStatusSchema,
  issuedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  contractor: z.object({ id: z.string(), name: z.string(), nip: z.string().nullable() }).nullable(),
});
export type InvoiceSummary = z.infer<typeof invoiceSummarySchema>;

export const invoiceListResponseSchema = z.object({
  data: z.array(invoiceSummarySchema),
  total: z.number(),
  totalGross: z.string(),
  page: z.number(),
  limit: z.number(),
});
export type InvoiceListResponse = z.infer<typeof invoiceListResponseSchema>;

/** Served by detail, create, update, issue, revert, payment and correction. */
export const invoiceDetailSchema = invoiceSummarySchema.omit({ contractor: true }).extend({
  saleDate: z.string().nullable(),
  placeOfIssue: z.string(),
  sellerName: z.string().nullable(),
  sellerNip: z.string().nullable(),
  buyerName: z.string().nullable(),
  buyerNip: z.string().nullable(),
  paymentReceived: z.string(),
  paymentMethod: paymentMethodSchema,
  paymentDueDate: z.string().nullable(),
  notes: z.string().nullable(),
  correctedInvoiceNumber: z.string().nullable(),
  correctionMode: invoiceCorrectionModeSchema.nullable(),
  correctionReason: z.string().nullable(),
  correctionImpactType: z.string().nullable(),
  correctedInvoice: z.object({
    id: z.string(),
    invoiceNumber: z.string().nullable(),
    issueDate: z.string(),
    ksefReference: z.string().nullable(),
  }).nullable(),
  ksefReference: z.string().nullable(),
  lines: z.array(invoiceLineSchema),
  vatBreakdown: z.array(vatBreakdownEntrySchema),
});
export type InvoiceDetail = z.infer<typeof invoiceDetailSchema>;

export const listInvoicesQuerySchema = z.object({
  status: z.enum(['DRAFT', 'ISSUED', 'CANCELLED']).exactOptional(),
  ksefStatus: ksefStatusSchema.exactOptional(),
  search: z.string().exactOptional(),
  issueMonth: z.string().exactOptional(),
  page: z.number().exactOptional(),
  limit: z.number().exactOptional(),
});
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;

export const invoiceVatRateSchema = z.enum(['23', '8', '5', '0', 'zw', 'np', 'oo']);

/** Body of both draft creation and draft update. */
export const createDraftBodySchema = z.object({
  contractorId: z.string().exactOptional(),
  issueDate: z.string(),
  saleDate: z.string().exactOptional(),
  paymentDueDate: z.string().exactOptional(),
  paymentMethod: paymentMethodSchema.exactOptional(),
  currency: z.string().exactOptional(),
  notes: z.string().exactOptional(),
  lines: z.array(z.object({
    position: z.number(),
    name: z.string(),
    unit: z.string().exactOptional(),
    quantity: z.string(),
    unitNetPrice: z.string(),
    vatRate: invoiceVatRateSchema,
  })),
});
export type CreateDraftBody = z.infer<typeof createDraftBodySchema>;

export const createCorrectionBodySchema = z.object({
  reason: z.string().exactOptional(),
  impactType: z.enum(['1', '2', '3']).exactOptional(),
  correctionMode: z.enum(['cancellation', 'formal']).exactOptional(),
  correctedInvoiceNumber: z.string().exactOptional(),
});
export type CreateCorrectionBody = z.infer<typeof createCorrectionBodySchema>;

export const recordPaymentBodySchema = z.object({ amount: z.string(), receivedAt: z.string().optional() });
export type RecordPaymentBody = z.infer<typeof recordPaymentBodySchema>;

export const sendInvoiceEmailResponseSchema = z.object({ emailId: z.string() });
export type SendInvoiceEmailResponse = z.infer<typeof sendInvoiceEmailResponseSchema>;

const monthlyTotalsSchema = z.object({ gross: z.string(), vat: z.string(), invoiceCount: z.number() });

export const dashboardSummarySchema = z.object({
  environment: ksefEnvironmentSchema,
  totalInvoices: z.number(),
  contractorCount: z.number(),
  ksefCounts: z.object({
    accepted: z.number(),
    pending: z.number(),
    rejected: z.number(),
    notSubmitted: z.number(),
  }),
  salesByMonth: z.array(monthlyTotalsSchema.extend({ year: z.number(), month: z.number() })),
  currentMonth: monthlyTotalsSchema,
  attention: z.object({ rejected: z.number(), notSubmitted: z.number(), incoming: z.number() }),
  recentInvoices: z.array(invoiceSummarySchema),
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
