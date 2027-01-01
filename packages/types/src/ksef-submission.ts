import { z } from 'zod';

// Contracts for the KSeF endpoints of outgoing invoices. ksef.ts describes the KSeF protocol itself.
export const ksefSubmitResponseSchema = z.object({
  referenceNumber: z.string(),
  submissionId: z.string(),
  ksefReference: z.string().optional(),
});
export type KsefSubmitResponse = z.infer<typeof ksefSubmitResponseSchema>;

/** Served by the status poll and by manual reconciliation. */
export const ksefStatusResponseSchema = z.object({
  status: z.enum(['accepted', 'rejected', 'pending']),
  ksefReferenceNumber: z.string().optional(),
});
export type KsefStatusResponse = z.infer<typeof ksefStatusResponseSchema>;

export const ksefReconciliationBodySchema = z.object({
  sessionReferenceNumber: z.string(),
  referenceNumber: z.string(),
});
export type KsefReconciliationBody = z.infer<typeof ksefReconciliationBodySchema>;

export const ksefQueueEntrySchema = z.object({
  id: z.string(),
  invoiceNumber: z.string().nullable(),
  issueDate: z.string(),
  totalGross: z.string(),
  currency: z.string(),
  ksefStatus: z.literal('OFFLINE_QUEUED'),
  blockedReason: z.string().nullable(),
  updatedAt: z.string(),
});
export type KsefQueueEntry = z.infer<typeof ksefQueueEntrySchema>;
