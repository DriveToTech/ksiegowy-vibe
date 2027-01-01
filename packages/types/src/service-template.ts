import { z } from 'zod';

// Contracts for service templates and the per-contractor rates that override them.
export const serviceTemplateSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  name: z.string(),
  unit: z.string(),
  // A free-form string column, so responses are not narrowed to the request enum.
  vatRate: z.string(),
  description: z.string().nullable(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ServiceTemplate = z.infer<typeof serviceTemplateSchema>;

export const contractorServiceRateSchema = z.object({
  id: z.string(),
  contractorId: z.string(),
  serviceTemplateId: z.string(),
  unitNetPrice: z.string(),
  currency: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  serviceTemplate: serviceTemplateSchema.pick({ id: true, name: true, unit: true, vatRate: true, description: true }),
});
export type ContractorServiceRate = z.infer<typeof contractorServiceRateSchema>;

export const listServiceTemplatesQuerySchema = z.object({
  includeInactive: z.enum(['true', 'false']).optional(),
});
export type ListServiceTemplatesQuery = z.infer<typeof listServiceTemplatesQuerySchema>;

export const createServiceTemplateBodySchema = z.object({
  name: z.string(),
  unit: z.string().optional(),
  vatRate: z.enum(['23', '8', '5', '0', 'zw', 'np', 'oo']).optional(),
  description: z.string().optional(),
});
export type CreateServiceTemplateBody = z.infer<typeof createServiceTemplateBodySchema>;

export const updateServiceTemplateBodySchema = createServiceTemplateBodySchema
  .partial()
  .extend({ isActive: z.boolean().optional() });
export type UpdateServiceTemplateBody = z.infer<typeof updateServiceTemplateBodySchema>;

export const createContractorServiceRateBodySchema = z.object({
  serviceTemplateId: z.string(),
  unitNetPrice: z.string(),
  currency: z.string().optional(),
});
export type CreateContractorServiceRateBody = z.infer<typeof createContractorServiceRateBodySchema>;

export const updateContractorServiceRateBodySchema = createContractorServiceRateBodySchema
  .pick({ unitNetPrice: true, currency: true })
  .partial();
export type UpdateContractorServiceRateBody = z.infer<typeof updateContractorServiceRateBodySchema>;
