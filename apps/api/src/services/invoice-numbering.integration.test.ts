import type { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createCompanyFixture, createIntegrationDatabase, removeCompanyFixtures } from './integration/company-fixture.js';
import { assignNextInvoiceNumber } from './invoice.service.js';

describe('assignNextInvoiceNumber()', () => {
  let database: PrismaClient;
  const createdCompanyIds: string[] = [];
  const rememberCompany = (companyId: string): void => {
    createdCompanyIds.push(companyId);
  };

  beforeAll(() => {
    database = createIntegrationDatabase();
  });

  afterEach(async () => {
    await removeCompanyFixtures(database, createdCompanyIds);
  });

  afterAll(async () => {
    await database.$disconnect();
  });

  it('assigns unique gapless numbers to concurrent assignments for the same company and period', async () => {
    const { companyId } = await createCompanyFixture(database, rememberCompany);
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
    const firstCompany = await createCompanyFixture(database, rememberCompany);
    const secondCompany = await createCompanyFixture(database, rememberCompany);

    const assignedNumbers = await Promise.all([
      assignNextInvoiceNumber(database, firstCompany.companyId, new Date('2026-11-05')),
      assignNextInvoiceNumber(database, firstCompany.companyId, new Date('2026-12-05')),
      assignNextInvoiceNumber(database, secondCompany.companyId, new Date('2026-12-05')),
    ]);

    expect(assignedNumbers).toEqual(['FV 1/11/2026', 'FV 1/12/2026', 'FV 1/12/2026']);
  });
});
