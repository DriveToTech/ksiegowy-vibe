import type { PrismaClient } from '@prisma/client';
import type { CreateContractorBody, ListContractorsQuery, UpdateContractorBody } from '@ksiegowy/types';
import { CompanyDomainError } from '../lib/company-domain-error.js';

export const listContractors = (prisma: PrismaClient, companyId: string, status: NonNullable<ListContractorsQuery['status']>) =>
  prisma.contractor.findMany({
    where: { companyId, ...(status === 'all' ? {} : { isActive: status === 'active' }) },
    orderBy: { name: 'asc' }
  });

/** A contractor of another company is reported as missing. */
export const getCompanyContractor = async (prisma: PrismaClient, companyId: string, contractorId: string) => {
  const contractor = await prisma.contractor.findUnique({ where: { id: contractorId } });
  if (!contractor || contractor.companyId !== companyId) throw new CompanyDomainError(404, 'Contractor not found');
  return contractor;
};

export const createContractor = (prisma: PrismaClient, companyId: string, body: CreateContractorBody) =>
  prisma.contractor.create({
    data: {
      companyId,
      name: body.name,
      nip: body.nip ?? null,
      pesel: body.pesel ?? null,
      addressLine1: body.addressLine1 ?? null,
      addressLine2: body.addressLine2 ?? null,
      countryCode: body.countryCode ?? 'PL',
      email: body.email ?? null,
      phone: body.phone ?? null,
      bankAccount: body.bankAccount ?? null,
      notes: body.notes ?? null
    }
  });

export const updateContractor = async (prisma: PrismaClient, companyId: string, contractorId: string, body: UpdateContractorBody) => {
  await getCompanyContractor(prisma, companyId, contractorId);

  // Build only-defined update payload
  const data: Record<string, string | boolean | null | undefined> = {};

  if (body.name !== undefined) data.name = body.name;
  if ('nip' in body) data.nip = body.nip ?? null;
  if ('pesel' in body) data.pesel = body.pesel ?? null;
  if ('addressLine1' in body) data.addressLine1 = body.addressLine1 ?? null;
  if ('addressLine2' in body) data.addressLine2 = body.addressLine2 ?? null;
  if (body.countryCode !== undefined) data.countryCode = body.countryCode;
  if ('email' in body) data.email = body.email ?? null;
  if ('phone' in body) data.phone = body.phone ?? null;
  if ('bankAccount' in body) data.bankAccount = body.bankAccount ?? null;
  if ('notes' in body) data.notes = body.notes ?? null;
  if (body.isActive !== undefined) data.isActive = body.isActive;

  if (Object.keys(data).length === 0) {
    throw new CompanyDomainError(400, 'No updatable fields provided');
  }

  return prisma.contractor.update({ where: { id: contractorId }, data });
};
