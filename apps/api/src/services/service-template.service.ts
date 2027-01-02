import type { PrismaClient } from '@prisma/client';
import type { CreateServiceTemplateBody, UpdateServiceTemplateBody } from '@ksiegowy/types';
import { CompanyDomainError } from '../lib/company-domain-error.js';

export const listServiceTemplates = (prisma: PrismaClient, companyId: string, { includeInactive }: { includeInactive: boolean }) =>
  prisma.serviceTemplate.findMany({
    where: { companyId, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: { name: 'asc' }
  });

/** A template of another company is reported as missing. */
export const getCompanyServiceTemplate = async (prisma: PrismaClient, companyId: string, templateId: string) => {
  const template = await prisma.serviceTemplate.findUnique({ where: { id: templateId } });
  if (!template || template.companyId !== companyId) throw new CompanyDomainError(404, 'Service template not found');
  return template;
};

export const createServiceTemplate = (prisma: PrismaClient, companyId: string, body: CreateServiceTemplateBody) =>
  prisma.serviceTemplate.create({
    data: {
      companyId,
      name: body.name,
      unit: body.unit ?? 'szt.',
      vatRate: body.vatRate ?? '23',
      description: body.description ?? null
    }
  });

export const updateServiceTemplate = async (prisma: PrismaClient, companyId: string, templateId: string, body: UpdateServiceTemplateBody) => {
  await getCompanyServiceTemplate(prisma, companyId, templateId);

  const data: Record<string, string | boolean | null | undefined> = {};
  if (body.name !== undefined) data.name = body.name;
  if (body.unit !== undefined) data.unit = body.unit;
  if (body.vatRate !== undefined) data.vatRate = body.vatRate;
  if ('description' in body) data.description = body.description ?? null;
  if (body.isActive !== undefined) data.isActive = body.isActive;

  if (Object.keys(data).length === 0) throw new CompanyDomainError(400, 'No updatable fields provided');

  return prisma.serviceTemplate.update({ where: { id: templateId }, data });
};

/** Soft delete: the template stays for existing contractor rates. */
export const deactivateServiceTemplate = async (prisma: PrismaClient, companyId: string, templateId: string): Promise<void> => {
  await getCompanyServiceTemplate(prisma, companyId, templateId);
  await prisma.serviceTemplate.update({ where: { id: templateId }, data: { isActive: false } });
};
