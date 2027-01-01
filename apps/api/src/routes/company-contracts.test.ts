import { Prisma, type Company, type Contractor, type PrismaClient, type ServiceTemplate } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import {
  acceptedInviteSchema,
  companyKsefSettingsSchema,
  companyLookupResultSchema,
  companySchema,
  contractorSchema,
  contractorServiceRateSchema,
  contractorSummarySchema,
  contractorWithTurnoverSchema,
  createdInviteSchema,
  inviteSchema,
  memberSchema,
  serviceTemplateSchema,
} from '@ksiegowy/types';
import { buildApp } from '../app.js';
import type { AccessTokenPayload } from '../lib/auth-config.js';
import { authConfig, householdDatabase } from './tenant-isolation-fixtures.js';

// The real route responses must satisfy the shared DTOs exactly: a key the schema lacks is stripped by
// Zod and fails the equality, a key the route drops fails the parse.

vi.mock('../services/company-registry.service.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  lookupCompanyByNip: vi.fn(async () => ({
    name: 'Registry Company', nip: '1234563218', addressLine1: 'Main 1', addressLine2: null,
    vatStatus: 'EXEMPT', checkedAt: '2026-01-01T00:00:00.000Z', requestId: null,
  })),
}));

interface ContractSchema {
  safeParse(payload: unknown): unknown;
}

const createdAt = new Date('2026-01-01T00:00:00.000Z');

const company = () => Builder<Company>()
  .id('company-1').name('Example').nip('1234563218').addressLine1('Main 1').addressLine2(null).email('office@example.com')
  .phone(null).bankName(null).bankAccount(null).vatStatus('ACTIVE').ksefEnv('TEST').invoiceNumberPattern(null)
  .ksefTokenEnc('secret').createdAt(createdAt).updatedAt(createdAt)
  .build();

const contractor = () => Builder<Contractor>()
  .id('contractor-1').companyId('company-1').name('Buyer').nip(null).pesel(null).addressLine1('Side 2').addressLine2(null)
  .countryCode('PL').email(null).phone(null).bankAccount(null).notes(null).isActive(true)
  .createdAt(createdAt).updatedAt(createdAt)
  .build();

const serviceTemplate = () => Builder<ServiceTemplate>()
  .id('template-1').companyId('company-1').name('Work').unit('h').vatRate('23').description(null).isActive(true)
  .createdAt(createdAt).updatedAt(createdAt)
  .build();

const serviceRate = () => ({
  id: 'rate-1', contractorId: 'contractor-1', serviceTemplateId: 'template-1', unitNetPrice: new Prisma.Decimal('120.5000'),
  currency: 'PLN', createdAt, updatedAt: createdAt, serviceTemplate: serviceTemplate(),
});

const membership = () => ({
  companyId: 'company-1', userId: 'user-2', role: 'ADMIN', createdAt,
  user: { id: 'user-2', email: 'member@example.com', name: null, avatarUrl: null },
});

const invite = () => ({
  id: 'invite-1', companyId: 'company-1', email: 'admin@example.com', role: 'VIEWER', token: 'invite-token',
  expiresAt: new Date('2099-01-01T00:00:00.000Z'), acceptedAt: null, createdAt,
});

const request = async (
  prismaMocks: Record<string, unknown>,
  options: { method: 'GET' | 'POST' | 'PATCH'; url: string; payload?: object },
) => {
  const prisma = {
    companyMembership: { findUnique: vi.fn(async () => ({ role: 'ADMIN' })) },
    ...prismaMocks,
  } as unknown as PrismaClient;
  const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
  const payload: AccessTokenPayload = { sub: 'admin-1', email: 'admin@example.com', name: 'Admin' };
  const authToken = (app.jwt as unknown as { access: { sign: (value: AccessTokenPayload) => string } }).access.sign(payload);

  const response = await app.inject({
    ...options,
    cookies: { auth_token: authToken },
    headers: { origin: 'http://localhost:3000', 'x-ksef-environment': 'TEST' },
  });
  await app.close();

  return response;
};

const expectContract = async (
  schema: ContractSchema,
  prismaMocks: Record<string, unknown>,
  options: Parameters<typeof request>[1],
) => {
  const response = await request(prismaMocks, options);

  expect([200, 201]).toContain(response.statusCode);
  expect(schema.safeParse(response.json())).toEqual({ success: true, data: response.json() });
};

describe('companiesRoutes()', () => {
  it('serves companies that satisfy the shared contract', async () => {
    const companyMocks = {
      findMany: vi.fn(async () => [company()]),
      findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => (where.id ? company() : null)),
      create: vi.fn(async () => company()),
      update: vi.fn(async () => company()),
    };
    const newCompany = { name: 'Example', nip: '1234563218', addressLine1: 'Main 1' };

    await expectContract(companySchema.array(), { company: companyMocks }, { method: 'GET', url: '/companies' });
    await expectContract(companySchema, { company: companyMocks }, { method: 'GET', url: '/companies/company-1' });
    await expectContract(companySchema, { company: companyMocks }, { method: 'POST', url: '/companies', payload: newCompany });
    await expectContract(companySchema, { company: companyMocks }, { method: 'PATCH', url: '/companies/company-1', payload: { name: 'Renamed' } });
  });

  it('serves KSeF settings and registry lookups that satisfy the shared contract', async () => {
    const prismaMocks = {
      company: { findUnique: vi.fn(async () => company()) },
      companyKsefCredential: { findMany: vi.fn(async () => [{ environment: 'TEST' }]) },
    };

    await expectContract(companyKsefSettingsSchema, prismaMocks, { method: 'GET', url: '/companies/company-1/ksef-settings' });
    await expectContract(companyLookupResultSchema, {}, { method: 'GET', url: '/companies/lookup?nip=1234563218' });
  });
});

describe('contractorsRoutes()', () => {
  it('serves contractors that satisfy the shared contract', async () => {
    const prismaMocks = {
      contractor: {
        findMany: vi.fn(async () => [contractor()]),
        findUnique: vi.fn(async () => contractor()),
        create: vi.fn(async () => contractor()),
        update: vi.fn(async () => contractor()),
      },
      invoice: { groupBy: vi.fn(async () => []) },
    };
    const url = '/companies/company-1/contractors';

    await expectContract(contractorWithTurnoverSchema.array(), prismaMocks, { method: 'GET', url });
    await expectContract(contractorSchema, prismaMocks, { method: 'GET', url: `${url}/contractor-1` });
    await expectContract(contractorSchema, prismaMocks, { method: 'POST', url, payload: { name: 'Buyer' } });
    await expectContract(contractorSchema, prismaMocks, { method: 'PATCH', url: `${url}/contractor-1`, payload: { name: 'Buyer' } });
  });

  it('serves a contractor summary that satisfies the shared contract', async () => {
    const totals = { _sum: { totalGross: new Prisma.Decimal('100'), paymentReceived: null } };
    const document = { id: 'invoice-1', invoiceNumber: null, invoiceType: 'KOR', issueDate: createdAt, totalGross: new Prisma.Decimal('100') };
    const prismaMocks = {
      contractor: { findUnique: vi.fn(async () => contractor()) },
      invoice: { aggregate: vi.fn(async () => totals), findMany: vi.fn(async () => [document]) },
    };

    await expectContract(contractorSummarySchema, prismaMocks, { method: 'GET', url: '/companies/company-1/contractors/contractor-1/summary' });
  });
});

describe('serviceTemplatesRoutes()', () => {
  it('serves templates and contractor rates that satisfy the shared contract', async () => {
    const prismaMocks = {
      contractor: { findUnique: vi.fn(async () => contractor()) },
      serviceTemplate: {
        findMany: vi.fn(async () => [serviceTemplate()]),
        findUnique: vi.fn(async () => serviceTemplate()),
        create: vi.fn(async () => serviceTemplate()),
        update: vi.fn(async () => serviceTemplate()),
      },
      contractorServiceRate: {
        findMany: vi.fn(async () => [serviceRate()]),
        findUnique: vi.fn(async () => serviceRate()),
        upsert: vi.fn(async () => serviceRate()),
        update: vi.fn(async () => serviceRate()),
      },
    };
    const templatesUrl = '/companies/company-1/service-templates';
    const ratesUrl = '/companies/company-1/contractors/contractor-1/service-rates';
    const newRate = { serviceTemplateId: 'template-1', unitNetPrice: '120.50' };

    await expectContract(serviceTemplateSchema.array(), prismaMocks, { method: 'GET', url: templatesUrl });
    await expectContract(serviceTemplateSchema, prismaMocks, { method: 'POST', url: templatesUrl, payload: { name: 'Work' } });
    await expectContract(serviceTemplateSchema, prismaMocks, { method: 'PATCH', url: `${templatesUrl}/template-1`, payload: { name: 'Work' } });
    await expectContract(contractorServiceRateSchema.array(), prismaMocks, { method: 'GET', url: ratesUrl });
    await expectContract(contractorServiceRateSchema, prismaMocks, { method: 'POST', url: ratesUrl, payload: newRate });
    await expectContract(contractorServiceRateSchema, prismaMocks, { method: 'PATCH', url: `${ratesUrl}/rate-1`, payload: { currency: 'EUR' } });
  });
});

describe('membersRoutes()', () => {
  it('serves members that satisfy the shared contract', async () => {
    const transaction = {
      companyMembership: {
        findUnique: vi.fn(async () => ({ role: 'VIEWER' })),
        update: vi.fn(async () => membership()),
      },
    };
    const prismaMocks = {
      companyMembership: { findUnique: vi.fn(async () => ({ role: 'ADMIN' })), findMany: vi.fn(async () => [membership()]) },
      $transaction: vi.fn(async (change: (client: typeof transaction) => unknown) => change(transaction)),
    };

    await expectContract(memberSchema.array(), prismaMocks, { method: 'GET', url: '/companies/company-1/members' });
    await expectContract(memberSchema, prismaMocks, { method: 'PATCH', url: '/companies/company-1/members/user-2', payload: { role: 'ADMIN' } });
  });

  it('serves invites that satisfy the shared contract', async () => {
    const prismaMocks = {
      user: { findUnique: vi.fn(async () => null) },
      userInvite: { findMany: vi.fn(async () => [invite()]), create: vi.fn(async () => invite()) },
    };
    const url = '/companies/company-1/invites';

    await expectContract(inviteSchema.array(), prismaMocks, { method: 'GET', url });
    await expectContract(createdInviteSchema, prismaMocks, { method: 'POST', url, payload: { email: 'new@example.com' } });
  });

  it('serves an accepted invite that satisfies the shared contract', async () => {
    const transaction = {
      userInvite: { updateMany: vi.fn(async () => ({ count: 1 })) },
      companyMembership: { create: vi.fn(async () => membership()) },
    };
    const prismaMocks = {
      userInvite: { findUnique: vi.fn(async () => invite()) },
      user: { findUnique: vi.fn(async () => ({ email: 'admin@example.com' })) },
      companyMembership: { findUnique: vi.fn(async () => null) },
      $transaction: vi.fn(async (change: (client: typeof transaction) => unknown) => change(transaction)),
    };

    await expectContract(acceptedInviteSchema, prismaMocks, { method: 'POST', url: '/invites/invite-token/accept' });
  });
});
