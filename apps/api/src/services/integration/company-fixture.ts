import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

export interface CompanyFixture {
  readonly companyId: string;
  readonly contractorId: string;
}

export const createIntegrationDatabase = (): PrismaClient => new PrismaClient({
  datasources: { db: { url: process.env.DATABASE_URL as string } },
});

/**
 * Every test owns a company with a unique NIP, so suites never share rows and
 * never need to truncate the database. Deleting the company cascades to the
 * contractors, invoices, files and incoming invoices created for it.
 */
export const createCompanyFixture = async (database: PrismaClient): Promise<CompanyFixture> => {
  const uniqueSuffix = crypto.randomUUID();
  const uniqueNip = String(BigInt(`0x${uniqueSuffix.replaceAll('-', '').slice(0, 12)}`) % 10_000_000_000n).padStart(10, '0');
  const company = await database.company.create({
    data: { name: `Integration ${uniqueSuffix}`, nip: uniqueNip, addressLine1: 'Integration Street 1' },
  });
  const contractor = await database.contractor.create({
    data: { companyId: company.id, name: 'Integration Buyer', countryCode: 'DE', addressLine1: 'Buyer Street 2' },
  });

  return { companyId: company.id, contractorId: contractor.id };
};

export const removeCompanyFixture = async (database: PrismaClient, companyId: string): Promise<void> => {
  await database.company.delete({ where: { id: companyId } });
};
