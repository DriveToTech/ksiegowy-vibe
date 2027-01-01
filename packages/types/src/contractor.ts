import { z } from 'zod';

// Contracts for the /companies/:companyId/contractors endpoints.
// Detail, create and update responses carry no turnover; only the list does.
export const contractorSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  name: z.string(),
  nip: z.string().nullable(),
  pesel: z.string().nullable(),
  addressLine1: z.string().nullable(),
  addressLine2: z.string().nullable(),
  countryCode: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  bankAccount: z.string().nullable(),
  notes: z.string().nullable(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Contractor = z.infer<typeof contractorSchema>;

export const contractorWithTurnoverSchema = contractorSchema.extend({
  turnover: z.string(),
  turnoverYear: z.number(),
});
export type ContractorWithTurnover = z.infer<typeof contractorWithTurnoverSchema>;

export const contractorSummaryDocumentSchema = z.object({
  id: z.string(),
  invoiceNumber: z.string().nullable(),
  invoiceType: z.enum(['VAT', 'KOR', 'ZAL', 'ROZ', 'UPR']),
  issueDate: z.string(),
  totalGross: z.string(),
});
export type ContractorSummaryDocument = z.infer<typeof contractorSummaryDocumentSchema>;

export const contractorSummarySchema = z.object({
  contractorId: z.string(),
  year: z.number(),
  turnover: z.string(),
  paidThisYear: z.string(),
  outstanding: z.string(),
  recentDocuments: z.array(contractorSummaryDocumentSchema),
});
export type ContractorSummary = z.infer<typeof contractorSummarySchema>;

export const listContractorsQuerySchema = z.object({
  status: z.enum(['active', 'inactive', 'all']).optional(),
  year: z.number().optional(),
});
export type ListContractorsQuery = z.infer<typeof listContractorsQuerySchema>;

export const contractorSummaryQuerySchema = z.object({ year: z.number().optional() });
export type ContractorSummaryQuery = z.infer<typeof contractorSummaryQuerySchema>;

export const createContractorBodySchema = z.object({
  name: z.string(),
  nip: z.string().optional(),
  pesel: z.string().optional(),
  addressLine1: z.string().optional(),
  addressLine2: z.string().optional(),
  countryCode: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  bankAccount: z.string().optional(),
  notes: z.string().optional(),
});
export type CreateContractorBody = z.infer<typeof createContractorBodySchema>;

export const updateContractorBodySchema = createContractorBodySchema
  .partial()
  .extend({ isActive: z.boolean().optional() });
export type UpdateContractorBody = z.infer<typeof updateContractorBodySchema>;
