import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

export interface CompanyFixture {
  readonly companyId: string;
  readonly contractorId: string;
}

/** Concurrency tests need enough pooled connections to overlap transactions truly. */
const MINIMUM_CONNECTION_LIMIT = 10;

export const createIntegrationDatabase = (): PrismaClient => {
  const databaseUrl = new URL(process.env.DATABASE_URL as string);
  if (!databaseUrl.searchParams.has('connection_limit')) {
    databaseUrl.searchParams.set('connection_limit', String(MINIMUM_CONNECTION_LIMIT));
  }
  return new PrismaClient({ datasources: { db: { url: databaseUrl.toString() } } });
};

/**
 * Every test owns a company with a unique NIP, so suites never share rows and
 * never need to truncate the database. Deleting the company cascades to the
 * contractors, invoices, files and incoming invoices created for it.
 *
 * The company is registered through onCompanyCreated before the contractor is
 * created, so a failing contractor insert cannot leak it.
 */
export const createCompanyFixture = async (
  database: PrismaClient,
  onCompanyCreated: (companyId: string) => void,
): Promise<CompanyFixture> => {
  const uniqueSuffix = crypto.randomUUID();
  const uniqueNip = String(BigInt(`0x${uniqueSuffix.replaceAll('-', '').slice(0, 12)}`) % 10_000_000_000n).padStart(10, '0');
  const company = await database.company.create({
    data: { name: `Integration ${uniqueSuffix}`, nip: uniqueNip, addressLine1: 'Integration Street 1' },
  });
  onCompanyCreated(company.id);
  const contractor = await database.contractor.create({
    data: { companyId: company.id, name: 'Integration Buyer', countryCode: 'DE', addressLine1: 'Buyer Street 2' },
  });

  return { companyId: company.id, contractorId: contractor.id };
};

export const removeCompanyFixtures = async (database: PrismaClient, companyIds: string[]): Promise<void> => {
  await database.company.deleteMany({ where: { id: { in: companyIds.splice(0) } } });
};
