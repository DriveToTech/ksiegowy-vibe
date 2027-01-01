import type { PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// Only the KSeF network edge is replaced; parsing and persistence run for real.
vi.mock('@ksiegowy/ksef-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createKsefClient: vi.fn(),
}));
vi.mock('./ksef-session.service.js', () => ({
  getOrCreateKsefSession: vi.fn(async () => 'access-token'),
  initKsefSession: vi.fn(async () => 'access-token'),
}));

import { createKsefClient } from '@ksiegowy/ksef-client';
import { createCompanyFixture, createIntegrationDatabase, removeCompanyFixtures } from './integration/company-fixture.js';
import { syncIncomingInvoicesFromKsef } from './ksef-incoming.service.js';

describe('syncIncomingInvoicesFromKsef()', () => {
  let database: PrismaClient;
  const createdCompanyIds: string[] = [];
  const logger = { info: vi.fn(), error: vi.fn() } as unknown as FastifyBaseLogger;
  const invoiceCount = 5;

  const stubKsefInvoices = (): string[] => {
    const uniqueRunId = crypto.randomUUID();
    const ksefReferences = Array.from({ length: invoiceCount }, (_, index) => `${uniqueRunId}-${index}`);
    const queryIncomingInvoices = vi.fn(async () => ({
      hasMore: false,
      invoiceHeaderList: ksefReferences.map((ksefNumber, index) => ({
        ksefNumber,
        invoiceNumber: `FV/${index + 1}`,
        issueDate: '2026-12-01',
        seller: { nip: '5260250995', name: 'Seller Integration' },
      })),
    }));
    const fetchInvoiceXml = vi.fn(async () => '<Faktura></Faktura>');
    vi.mocked(createKsefClient).mockReturnValue({ queryIncomingInvoices, fetchInvoiceXml } as unknown as ReturnType<typeof createKsefClient>);
    return ksefReferences;
  };

  const sync = (companyId: string) => syncIncomingInvoicesFromKsef(database, companyId, 'unused-key', 'TEST', '2026-12-01', '2026-12-31', logger);

  beforeAll(() => {
    database = createIntegrationDatabase();
  });

  afterEach(async () => {
    vi.clearAllMocks();
    await removeCompanyFixtures(database, createdCompanyIds);
  });

  afterAll(async () => {
    await database.$disconnect();
  });

  it('creates each incoming invoice once and skips them on a repeated run', async () => {
    const { companyId } = await createCompanyFixture(database, (createdCompanyId) => createdCompanyIds.push(createdCompanyId));
    const ksefReferences = stubKsefInvoices();

    const firstRun = await sync(companyId);
    const secondRun = await sync(companyId);

    expect({ created: firstRun.created, linked: firstRun.linked, skipped: firstRun.skipped }).toEqual({ created: invoiceCount, linked: 0, skipped: 0 });
    expect({ created: secondRun.created, linked: secondRun.linked, skipped: secondRun.skipped }).toEqual({ created: 0, linked: 0, skipped: invoiceCount });
    const storedReferences = await database.incomingInvoice.findMany({ where: { companyId, environment: 'TEST' }, select: { ksefReference: true } });
    expect(storedReferences.map((stored) => stored.ksefReference).sort()).toEqual([...ksefReferences].sort());
  });

  it('creates no duplicates when several syncs for the same company run concurrently', async () => {
    const { companyId } = await createCompanyFixture(database, (createdCompanyId) => createdCompanyIds.push(createdCompanyId));
    const ksefReferences = stubKsefInvoices();
    const concurrentRuns = 4;

    const results = await Promise.all(Array.from({ length: concurrentRuns }, () => sync(companyId)));

    const totalCreated = results.reduce((total, result) => total + result.created, 0);
    const totalSkipped = results.reduce((total, result) => total + result.skipped, 0);
    expect(totalCreated).toBe(invoiceCount);
    expect(totalSkipped).toBe(invoiceCount * (concurrentRuns - 1));
    const storedReferences = await database.incomingInvoice.findMany({ where: { companyId, environment: 'TEST' }, select: { ksefReference: true } });
    expect(storedReferences.map((stored) => stored.ksefReference).sort()).toEqual([...ksefReferences].sort());
  });

  it('links an uploaded invoice with the same seller and number instead of creating a duplicate', async () => {
    const { companyId } = await createCompanyFixture(database, (createdCompanyId) => createdCompanyIds.push(createdCompanyId));
    const ksefReferences = stubKsefInvoices();
    await database.incomingInvoice.create({
      data: { companyId, environment: 'TEST', source: 'upload', sellerNip: '5260250995', invoiceNumber: 'FV/1' },
    });

    const result = await sync(companyId);

    expect({ created: result.created, linked: result.linked, skipped: result.skipped }).toEqual({ created: invoiceCount - 1, linked: 1, skipped: 0 });
    const storedCount = await database.incomingInvoice.count({ where: { companyId, environment: 'TEST' } });
    expect(storedCount).toBe(ksefReferences.length);
  });
});
