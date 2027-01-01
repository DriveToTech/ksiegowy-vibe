import { z } from 'zod';

// Contracts for the /companies/:companyId/incoming endpoints. Response schemas stay non-strict, see auth.ts.
const ksefEnvironmentSchema = z.enum(['TEST', 'PRODUCTION']);

export const incomingInvoiceStatusSchema = z.enum([
  'UPLOADED',
  'OCR_PROCESSING',
  'OCR_DONE',
  'OCR_FAILED',
  'CONFIRMED',
  'REJECTED',
  'KSEF_SYNCED',
]);
export type IncomingInvoiceStatus = z.infer<typeof incomingInvoiceStatusSchema>;

/** The list carries no ksefReference: its response schema strips it. Only detail and upload do. */
export const incomingInvoiceSummarySchema = z.object({
  id: z.string(),
  companyId: z.string(),
  environment: ksefEnvironmentSchema,
  contractorId: z.string().nullable(),
  status: incomingInvoiceStatusSchema,
  sellerName: z.string().nullable(),
  sellerNip: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  issueDate: z.string().nullable(),
  totalGross: z.string().nullable(),
  currency: z.string().nullable(),
  ocrError: z.string().nullable(),
  ksefEnvironment: ksefEnvironmentSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  contractor: z.object({ id: z.string(), name: z.string(), nip: z.string().nullable() }).nullable(),
});
export type IncomingInvoiceSummary = z.infer<typeof incomingInvoiceSummarySchema>;

export const incomingInvoiceListResponseSchema = z.object({
  data: z.array(incomingInvoiceSummarySchema),
  total: z.number(),
  page: z.number(),
  limit: z.number(),
});
export type IncomingInvoiceListResponse = z.infer<typeof incomingInvoiceListResponseSchema>;

export const uploadedIncomingInvoiceSchema = incomingInvoiceSummarySchema.extend({
  ksefReference: z.string().nullable(),
});
export type UploadedIncomingInvoice = z.infer<typeof uploadedIncomingInvoiceSchema>;

/** Served by detail and confirm. */
export const incomingInvoiceDetailSchema = uploadedIncomingInvoiceSchema.extend({
  sellerAddress: z.string().nullable(),
  buyerName: z.string().nullable(),
  buyerNip: z.string().nullable(),
  saleDate: z.string().nullable(),
  totalNet: z.string().nullable(),
  totalVat: z.string().nullable(),
  // Free text: OCR and KSeF XML store whatever the document says.
  paymentMethod: z.string().nullable(),
  dueDate: z.string().nullable(),
  bankAccount: z.string().nullable(),
  notes: z.string().nullable(),
  ocrConfidence: z.number().nullable(),
  ocrModel: z.string().nullable(),
  confirmedAt: z.string().nullable(),
  fileRecords: z.array(z.object({
    id: z.string(),
    type: z.string(),
    mimeType: z.string(),
    sizeBytes: z.number(),
    createdAt: z.string(),
  })),
});
export type IncomingInvoiceDetail = z.infer<typeof incomingInvoiceDetailSchema>;

export const listIncomingInvoicesQuerySchema = z.object({
  status: z.string().optional(),
  page: z.number().optional(),
  limit: z.number().optional(),
});
export type ListIncomingInvoicesQuery = z.infer<typeof listIncomingInvoicesQuerySchema>;

export const confirmIncomingInvoiceBodySchema = z.object({
  contractorId: z.string().exactOptional(),
  invoiceNumber: z.string().exactOptional(),
  issueDate: z.string().exactOptional(),
  saleDate: z.string().exactOptional(),
  totalNet: z.string().exactOptional(),
  totalVat: z.string().exactOptional(),
  totalGross: z.string().exactOptional(),
  currency: z.string().exactOptional(),
  notes: z.string().exactOptional(),
});
export type ConfirmIncomingInvoiceBody = z.infer<typeof confirmIncomingInvoiceBodySchema>;

/** One server-sent event of the OCR status stream. */
export const incomingOcrStatusEventSchema = z.union([
  z.object({
    status: incomingInvoiceStatusSchema,
    ocrError: z.string().nullable(),
    ocrModel: z.string().nullable(),
  }),
  z.object({ error: z.string() }),
]);
export type IncomingOcrStatusEvent = z.infer<typeof incomingOcrStatusEventSchema>;

export const ksefIncomingSyncBodySchema = z.object({ dateFrom: z.string(), dateTo: z.string() });
export type KsefIncomingSyncBody = z.infer<typeof ksefIncomingSyncBodySchema>;

export const ksefIncomingSyncResultSchema = z.object({
  syncId: z.string(),
  created: z.number(),
  linked: z.number(),
  skipped: z.number(),
});
export type KsefIncomingSyncResult = z.infer<typeof ksefIncomingSyncResultSchema>;
