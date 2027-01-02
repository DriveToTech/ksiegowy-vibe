import type { PrismaClient } from '@prisma/client';
import type { CreateContractorServiceRateBody, UpdateContractorServiceRateBody } from '@ksiegowy/types';
import { CompanyDomainError } from '../lib/company-domain-error.js';
import { getCompanyContractor } from './contractor.service.js';
import { getCompanyServiceTemplate } from './service-template.service.js';

interface ContractorKey { companyId: string; contractorId: string }

const rateInclude = { serviceTemplate: { select: { id: true, name: true, unit: true, vatRate: true, description: true } } } as const;

const assertContractorRate = async (prisma: PrismaClient, { companyId, contractorId }: ContractorKey, rateId: string): Promise<void> => {
  await getCompanyContractor(prisma, companyId, contractorId);

  const rate = await prisma.contractorServiceRate.findUnique({ where: { id: rateId } });
  if (!rate || rate.contractorId !== contractorId) throw new CompanyDomainError(404, 'Rate not found');
};

export const listContractorServiceRates = async (prisma: PrismaClient, { companyId, contractorId }: ContractorKey) => {
  await getCompanyContractor(prisma, companyId, contractorId);

  return prisma.contractorServiceRate.findMany({
    where: { contractorId },
    include: rateInclude,
    orderBy: { serviceTemplate: { name: 'asc' } }
  });
};

export const saveContractorServiceRate = async (
  prisma: PrismaClient,
  { companyId, contractorId }: ContractorKey,
  { serviceTemplateId, unitNetPrice, currency = 'PLN' }: CreateContractorServiceRateBody
) => {
  await getCompanyContractor(prisma, companyId, contractorId);
  await getCompanyServiceTemplate(prisma, companyId, serviceTemplateId);

  return prisma.contractorServiceRate.upsert({
    where: { contractorId_serviceTemplateId: { contractorId, serviceTemplateId } },
    create: { contractorId, serviceTemplateId, unitNetPrice, currency },
    update: { unitNetPrice, currency },
    include: rateInclude
  });
};

export const updateContractorServiceRate = async (
  prisma: PrismaClient,
  key: ContractorKey,
  rateId: string,
  body: UpdateContractorServiceRateBody
) => {
  await assertContractorRate(prisma, key, rateId);

  const data: Record<string, string> = {};
  if (body.unitNetPrice !== undefined) data.unitNetPrice = body.unitNetPrice;
  if (body.currency !== undefined) data.currency = body.currency;

  if (Object.keys(data).length === 0) throw new CompanyDomainError(400, 'No updatable fields provided');

  return prisma.contractorServiceRate.update({ where: { id: rateId }, data, include: rateInclude });
};

export const deleteContractorServiceRate = async (prisma: PrismaClient, key: ContractorKey, rateId: string): Promise<void> => {
  await assertContractorRate(prisma, key, rateId);
  await prisma.contractorServiceRate.delete({ where: { id: rateId } });
};
