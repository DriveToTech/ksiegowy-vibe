import type { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createCompanyFixture, createIntegrationDatabase, removeCompanyFixture } from './integration/company-fixture.js';
import { assignNextInvoiceNumber } from './invoice.service.js';

describe('assignNextInvoiceNumber() on PostgreSQL', () => {
  let database: PrismaClient;
  const createdCompanyIds: string[] = [];

  beforeAll(() => {
    database = createIntegrationDatabase();
  });

  afterEach(async () => {
    await Promise.all(createdCompanyIds.splice(0).map((companyId) => removeCompanyFixture(database, companyId)));
  });

  afterAll(async () => {
    await database.$disconnect();
  });

  it('assigns unique gapless numbers to concurrent assignments for the same company and period', async () => {
    const { companyId } = await createCompanyFixture(database);
    createdCompanyIds.push(companyId);
    const concurrentAssignments = 12;

    const assignedNumbers = await Promise.all(
      Array.from({ length: concurrentAssignments }, () => assignNextInvoiceNumber(database, companyId, new Date('2026-12-10'))),
    );

    const expectedNumbers = Array.from({ length: concurrentAssignments }, (_, index) => `FV ${index + 1}/12/2026`);
    expect([...assignedNumbers].sort()).toEqual([...expectedNumbers].sort());
    const company = await database.company.findUniqueOrThrow({ where: { id: companyId }, select: { invoiceSeq: true } });
    expect(company.invoiceSeq).toEqual({ '2026-12': concurrentAssignments });
  });

  it('keeps independent counters per period and per company', async () => {
    const firstCompany = await createCompanyFixture(database);
    const secondCompany = await createCompanyFixture(database);
    createdCompanyIds.push(firstCompany.companyId, secondCompany.companyId);

    const assignedNumbers = await Promise.all([
      assignNextInvoiceNumber(database, firstCompany.companyId, new Date('2026-11-05')),
      assignNextInvoiceNumber(database, firstCompany.companyId, new Date('2026-12-05')),
      assignNextInvoiceNumber(database, secondCompany.companyId, new Date('2026-12-05')),
    ]);

    expect(assignedNumbers).toEqual(['FV 1/11/2026', 'FV 1/12/2026', 'FV 1/12/2026']);
  });
});
