import { z } from 'zod';

// Contracts for the /companies endpoints. Response schemas stay non-strict, see auth.ts.
export const companyKsefEnvironmentSchema = z.enum(['TEST', 'PRODUCTION']);
export type CompanyKsefEnvironment = z.infer<typeof companyKsefEnvironmentSchema>;

export const companyVatStatusSchema = z.enum(['ACTIVE', 'EXEMPT', 'NO_VAT']);
export type CompanyVatStatus = z.infer<typeof companyVatStatusSchema>;

export const companySchema = z.object({
  id: z.string(),
  name: z.string(),
  nip: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  bankName: z.string().nullable(),
  bankAccount: z.string().nullable(),
  vatStatus: companyVatStatusSchema,
  ksefEnv: companyKsefEnvironmentSchema,
  invoiceNumberPattern: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Company = z.infer<typeof companySchema>;

export const companyLookupResultSchema = z.object({
  name: z.string(),
  nip: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string().nullable(),
  vatStatus: companyVatStatusSchema,
  checkedAt: z.string(),
  requestId: z.string().nullable(),
});
export type CompanyLookupResult = z.infer<typeof companyLookupResultSchema>;

export const companyKsefCredentialStatusSchema = z.object({
  environment: companyKsefEnvironmentSchema,
  hasToken: z.boolean(),
});
export type CompanyKsefCredentialStatus = z.infer<typeof companyKsefCredentialStatusSchema>;

export const companyKsefSettingsSchema = z.object({
  defaultEnvironment: companyKsefEnvironmentSchema,
  credentials: z.array(companyKsefCredentialStatusSchema),
});
export type CompanyKsefSettings = z.infer<typeof companyKsefSettingsSchema>;

export const companyLookupQuerySchema = z.object({ nip: z.string() });
export type CompanyLookupQuery = z.infer<typeof companyLookupQuerySchema>;

export const createCompanyBodySchema = z.object({
  name: z.string(),
  nip: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  bankName: z.string().optional(),
  bankAccount: z.string().optional(),
  vatStatus: companyVatStatusSchema.optional(),
  ksefEnv: companyKsefEnvironmentSchema.optional(),
});
export type CreateCompanyBody = z.infer<typeof createCompanyBodySchema>;

export const updateCompanyBodySchema = createCompanyBodySchema
  .omit({ nip: true, vatStatus: true, ksefEnv: true })
  .partial()
  .extend({ invoiceNumberPattern: z.string().nullable().optional() });
export type UpdateCompanyBody = z.infer<typeof updateCompanyBodySchema>;

export const companyKsefTokenBodySchema = z.object({ ksefToken: z.string() });
export type CompanyKsefTokenBody = z.infer<typeof companyKsefTokenBodySchema>;

export const companyKsefSettingsBodySchema = z.object({
  ksefToken: z.string(),
  ksefEnv: companyKsefEnvironmentSchema,
});
export type CompanyKsefSettingsBody = z.infer<typeof companyKsefSettingsBodySchema>;

export const companyKsefDefaultEnvironmentBodySchema = z.object({
  defaultEnvironment: companyKsefEnvironmentSchema,
});
export type CompanyKsefDefaultEnvironmentBody = z.infer<typeof companyKsefDefaultEnvironmentBodySchema>;
