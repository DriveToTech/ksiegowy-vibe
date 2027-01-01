import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app.js';
import type { BuildAppOptions } from '../../app.js';
import type { AccessTokenPayload, AuthConfig } from '../../lib/auth-config.js';

const householdDatabase = {
  $disconnect: vi.fn(async () => undefined)
} as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>;
import {
  getCorrectionAmountPrefix,
  mapCorrectionModeToDatabase,
  normalizeCorrectionRequest,
  requireAcceptedKsefReference,
} from '../../services/invoice-correction.service.js';
import {
  buildInvoiceKsefStateInclude,
  resolveInvoiceKsefState,
} from '../../services/invoice-detail-query.js';

const authConfig: AuthConfig = {
  nodeEnv: 'test',
  jwt: {
    accessSecret: 'test-access-secret',
    refreshSecret: 'test-refresh-secret',
    accessTtl: '15m',
    refreshTtl: '30d',
  },
  cookies: {
    accessTokenName: 'auth_token',
    refreshTokenName: 'refresh_token',
    accessMaxAgeSeconds: 900,
    refreshMaxAgeSeconds: 2592000,
    secure: false,
    sameSite: 'lax',
    path: '/',
  },
  google: {
    enabled: false,
    missingEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'],
    providedEnv: [],
  },
};

const signAccessToken = (app: Awaited<ReturnType<typeof buildApp>>, payload: AccessTokenPayload): string => {
  return (app.jwt as unknown as { access: { sign: (value: AccessTokenPayload) => string } }).access.sign(payload);
};

const createDecimal = (value: string) => ({ toString: () => value });

const createDraftInvoice = (overrides: Partial<{
  companyId: string;
  environment: KsefEnvironment;
  contractorId: string | null;
  invoiceNumber: string | null;
  status: string;
  invoiceType: string;
  issueDate: Date;
  saleDate: Date | null;
  placeOfIssue: string;
  sellerName: string | null;
  sellerNip: string | null;
  buyerName: string | null;
  buyerNip: string | null;
  totalNet: { toString(): string };
  totalVat: { toString(): string };
  totalGross: { toString(): string };
  paymentReceived: { toString(): string };
  paymentMethod: string;
  paymentDueDate: Date | null;
  currency: string;
  notes: string | null;
  correctedInvoiceNumber: string | null;
  correctionMode: 'CANCELLATION' | 'FORMAL' | null;
  correctionReason: string | null;
  correctionImpactType: string | null;
  correctedInvoice: null;
  ksefStates: Array<{ status: string; ksefReference: string | null }>;
  issuedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  lines: Array<{
    id: string;
    position: number;
    name: string;
    unit: string | null;
    quantity: { toString(): string };
    unitNetPrice: { toString(): string };
    vatRate: string;
    netValue: { toString(): string };
    vatValue: { toString(): string };
    grossValue: { toString(): string };
  }>;
  vatBreakdown: Array<{
    id: string;
    vatRate: string;
    netAmount: { toString(): string };
    vatAmount: { toString(): string };
  }>;
}> = {}) => ({
  id: 'invoice-1',
  companyId: 'company-1',
  environment: 'TEST' as KsefEnvironment,
  contractorId: 'contractor-1',
  invoiceNumber: null,
  status: 'DRAFT',
  invoiceType: 'VAT',
  issueDate: new Date('2026-05-01T00:00:00.000Z'),
  saleDate: null,
  placeOfIssue: 'Warsaw',
  sellerName: null,
  sellerNip: null,
  buyerName: null,
  buyerNip: null,
  totalNet: createDecimal('10.00'),
  totalVat: createDecimal('2.30'),
  totalGross: createDecimal('12.30'),
  paymentReceived: createDecimal('0.00'),
  paymentMethod: 'BANK_TRANSFER',
  paymentDueDate: null,
  currency: 'PLN',
  notes: null,
  correctedInvoiceNumber: null,
  correctionMode: null,
  correctionReason: null,
  correctionImpactType: null,
  correctedInvoice: null,
  ksefStates: [],
  issuedAt: null,
  createdAt: new Date('2026-05-01T08:00:00.000Z'),
  updatedAt: new Date('2026-05-01T08:00:00.000Z'),
  lines: [
    {
      id: 'line-1',
      position: 1,
      name: 'Service',
      unit: 'szt',
      quantity: createDecimal('1'),
      unitNetPrice: createDecimal('10.00'),
      vatRate: '23',
      netValue: createDecimal('10.00'),
      vatValue: createDecimal('2.30'),
      grossValue: createDecimal('12.30'),
    },
  ],
  vatBreakdown: [
    {
      id: 'vat-1',
      vatRate: '23',
      netAmount: createDecimal('10.00'),
      vatAmount: createDecimal('2.30'),
    },
  ],
  ...overrides,
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('resolveInvoiceKsefState()', () => {
  it('returns NOT_SENT when no ksefStates match the active environment', () => {
    const invoice = { ksefStates: [] };

    const result = resolveInvoiceKsefState(invoice);

    expect(result).toEqual({ status: 'NOT_SENT', ksefReference: null });
  });

  it('returns NOT_SENT when ksefStates is undefined', () => {
    const invoice = {};

    const result = resolveInvoiceKsefState(invoice);

    expect(result).toEqual({ status: 'NOT_SENT', ksefReference: null });
  });

  it('returns the matching environment state when present', () => {
    const invoice = {
      ksefStates: [{ status: 'ACCEPTED', ksefReference: '8982160168-20260411-5144C4800000-D5' }],
    };

    const result = resolveInvoiceKsefState(invoice);

    expect(result).toEqual({
      status: 'ACCEPTED',
      ksefReference: '8982160168-20260411-5144C4800000-D5',
    });
  });

  it('returns the first match when multiple states exist', () => {
    const invoice = {
      ksefStates: [
        { status: 'SUBMITTED', ksefReference: null },
        { status: 'ACCEPTED', ksefReference: '8982160168-20260411-5144C4800000-D5' },
      ],
    };

    const result = resolveInvoiceKsefState(invoice);

    expect(result).toEqual({ status: 'SUBMITTED', ksefReference: null });
  });

  it('returns state with null ksefReference when not yet accepted', () => {
    const invoice = {
      ksefStates: [{ status: 'SUBMITTED', ksefReference: null }],
    };

    const result = resolveInvoiceKsefState(invoice);

    expect(result).toEqual({ status: 'SUBMITTED', ksefReference: null });
  });
});

describe('requireAcceptedKsefReference()', () => {
  it('rejects ACCEPTED state without a non-empty KSeF reference', () => {
    expect(() => requireAcceptedKsefReference({ status: 'ACCEPTED', ksefReference: null }))
      .toThrow(expect.objectContaining({ code: 'KSEF_REFERENCE_NOT_ACCEPTED', message: 'Accepted invoice is missing its KSeF reference' }));
    expect(() => requireAcceptedKsefReference({ status: 'ACCEPTED', ksefReference: '  ' }))
      .toThrow('Accepted invoice is missing its KSeF reference');
  });

  it('returns the KSeF reference for a valid ACCEPTED state', () => {
    expect(requireAcceptedKsefReference({ status: 'ACCEPTED', ksefReference: 'KSEF-123' }))
      .toBe('KSEF-123');
  });
});

describe('buildInvoiceKsefStateInclude()', () => {
  it('produces the correct Prisma include shape for TEST environment', () => {
    const result = buildInvoiceKsefStateInclude('TEST' as KsefEnvironment);

    expect(result).toEqual({
      where: { environment: 'TEST' },
      select: {
        status: true,
        ksefReference: true,
      },
    });
  });

  it('produces the correct Prisma include shape for PRODUCTION environment', () => {
    const result = buildInvoiceKsefStateInclude('PRODUCTION' as KsefEnvironment);

    expect(result).toEqual({
      where: { environment: 'PRODUCTION' },
      select: {
        status: true,
        ksefReference: true,
      },
    });
  });
});

describe('normalizeCorrectionRequest()', () => {
  it('defaults to cancellation mode and negates values', () => {
    const result = normalizeCorrectionRequest({}, 'FV 1/4/2026');

    expect(result).toEqual({
      correctionMode: 'CANCELLATION',
      correctedInvoiceNumber: null,
      correctionReason: null,
      amountPrefix: '-',
    });
  });

  it('requires corrected invoice number or reason for formal corrections', () => {
    expect(() => normalizeCorrectionRequest({ correctionMode: 'formal' }, 'FV 1/4/2026')).toThrow(
      expect.objectContaining({ code: 'CORRECTION_INPUT_INVALID', message: 'Formal correction requires correctedInvoiceNumber or reason' }),
    );
  });

  it('rejects unchanged corrected invoice number in formal mode', () => {
    expect(() => normalizeCorrectionRequest(
      { correctionMode: 'formal', correctedInvoiceNumber: 'FV 1/4/2026' },
      'FV 1/4/2026',
    )).toThrow(expect.objectContaining({
      code: 'CORRECTION_NUMBER_MUST_DIFFER',
      message: 'Corrected invoice number must differ from the original invoice number',
    }));
  });

  it('rejects corrected invoice number in cancellation mode', () => {
    expect(() => normalizeCorrectionRequest(
      { correctionMode: 'cancellation', correctedInvoiceNumber: 'FV 2/4/2026' },
      'FV 1/4/2026',
    )).toThrow('correctedInvoiceNumber is only supported for formal corrections');
  });

  it('builds formal correction reason with corrected invoice number', () => {
    const result = normalizeCorrectionRequest(
      {
        correctionMode: 'formal',
        correctedInvoiceNumber: 'FV 2/4/2026',
        reason: 'Zmiana numeracji',
      },
      'FV 1/4/2026',
    );

    expect(result).toEqual({
      correctionMode: 'FORMAL',
      correctedInvoiceNumber: 'FV 2/4/2026',
      correctionReason: 'Korekta numeru faktury: bylo FV 1/4/2026, powinno byc FV 2/4/2026. Zmiana numeracji',
      amountPrefix: '',
    });
  });
});

describe('correction mode helpers', () => {
  it('maps correction modes to database values', () => {
    expect(mapCorrectionModeToDatabase(undefined)).toBe('CANCELLATION');
    expect(mapCorrectionModeToDatabase('cancellation')).toBe('CANCELLATION');
    expect(mapCorrectionModeToDatabase('formal')).toBe('FORMAL');
  });

  it('returns amount prefix per correction mode', () => {
    expect(getCorrectionAmountPrefix('CANCELLATION')).toBe('-');
    expect(getCorrectionAmountPrefix('FORMAL')).toBe('');
  });
});

describe('PUT /companies/:companyId/invoices/:id', () => {
  it('rejects negative unitNetPrice for regular draft invoices', async () => {
    const invoiceFindUnique = vi.fn(async () => createDraftInvoice());
    const prisma = {
      companyMembership: { findUnique: vi.fn(async () => ({ companyId: 'company-1', userId: 'user-1', role: 'ADMIN' })) },
      invoice: { findUnique: invoiceFindUnique },
      contractor: { findUnique: vi.fn(async () => ({ companyId: 'company-1' })) },
      $transaction: vi.fn(),
    } as unknown as PrismaClient;

    const app = await buildApp({
      logger: false,
      prismaClient: prisma,
      householdDatabaseClient: householdDatabase,
      authConfig,
    });

    const authToken = signAccessToken(app, {
      sub: 'user-1',
      email: 'test@example.com',
      name: 'Test User',
    });

    const response = await app.inject({
      method: 'PUT',
      url: '/companies/company-1/invoices/invoice-1',
      headers: { 'x-ksef-environment': 'TEST', origin: 'http://localhost:3000' },
      cookies: { auth_token: authToken },
      payload: {
        contractorId: 'contractor-1',
        issueDate: '2026-05-01',
        lines: [
          { position: 1, name: 'Correction', quantity: '1', unitNetPrice: '-50.00', vatRate: '23' },
        ],
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      message: 'Negative unitNetPrice is only supported for KOR drafts',
    });
    expect(invoiceFindUnique).toHaveBeenCalledOnce();
    expect(prisma.$transaction).not.toHaveBeenCalled();

    await app.close();
  });

  it('accepts negative unitNetPrice when updating KOR drafts', async () => {
    const existingInvoice = createDraftInvoice({ invoiceType: 'KOR' });
    const updatedInvoice = createDraftInvoice({
      invoiceType: 'KOR',
      totalNet: createDecimal('-50.00'),
      totalVat: createDecimal('-11.50'),
      totalGross: createDecimal('-61.50'),
      updatedAt: new Date('2026-05-02T08:00:00.000Z'),
      lines: [
        {
          id: 'line-1',
          position: 1,
          name: 'Correction',
          unit: 'szt',
          quantity: createDecimal('1.00'),
          unitNetPrice: createDecimal('-50.00'),
          vatRate: '23',
          netValue: createDecimal('-50.00'),
          vatValue: createDecimal('-11.50'),
          grossValue: createDecimal('-61.50'),
        },
      ],
      vatBreakdown: [
        {
          id: 'vat-1',
          vatRate: '23',
          netAmount: createDecimal('-50.00'),
          vatAmount: createDecimal('-11.50'),
        },
      ],
    });

    const invoiceFindUnique = vi.fn(async () => existingInvoice);
    const invoiceUpdate = vi.fn(async () => updatedInvoice);
    const invoiceLineDeleteMany = vi.fn(async () => ({ count: 1 }));
    const invoiceVatBreakdownDeleteMany = vi.fn(async () => ({ count: 1 }));
    const transaction = vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
      return callback({
        $queryRaw: vi.fn(async () => [{ status: 'DRAFT' }]),
        invoiceLine: { deleteMany: invoiceLineDeleteMany },
        invoiceVatBreakdown: { deleteMany: invoiceVatBreakdownDeleteMany },
        invoice: { update: invoiceUpdate },
      });
    });
    const prisma = {
      companyMembership: { findUnique: vi.fn(async () => ({ companyId: 'company-1', userId: 'user-1', role: 'ADMIN' })) },
      invoice: { findUnique: invoiceFindUnique },
      contractor: { findUnique: vi.fn(async () => ({ companyId: 'company-1' })) },
      $transaction: transaction,
    } as unknown as PrismaClient;

    const app = await buildApp({
      logger: false,
      prismaClient: prisma,
      householdDatabaseClient: householdDatabase,
      authConfig,
    });

    const authToken = signAccessToken(app, {
      sub: 'user-1',
      email: 'test@example.com',
      name: 'Test User',
    });

    const response = await app.inject({
      method: 'PUT',
      url: '/companies/company-1/invoices/invoice-1',
      headers: { 'x-ksef-environment': 'TEST', origin: 'http://localhost:3000' },
      cookies: { auth_token: authToken },
      payload: {
        contractorId: 'contractor-1',
        issueDate: '2026-05-01',
        lines: [
          { position: 1, name: 'Correction', quantity: '1', unitNetPrice: '-50.00', vatRate: '23' },
        ],
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      invoiceType: 'KOR',
      totalGross: '-61.50',
      lines: [
        {
          unitNetPrice: '-50.00',
          grossValue: '-61.50',
        },
      ],
    });
    expect(transaction).toHaveBeenCalledOnce();
    expect(invoiceLineDeleteMany).toHaveBeenCalledWith({ where: { invoiceId: 'invoice-1' } });
    expect(invoiceVatBreakdownDeleteMany).toHaveBeenCalledWith({ where: { invoiceId: 'invoice-1' } });
    expect(invoiceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          totalNet: '-50.00',
          totalVat: '-11.50',
          totalGross: '-61.50',
          lines: {
            create: [
              expect.objectContaining({
                unitNetPrice: '-50.00',
                netValue: '-50.00',
                vatValue: '-11.50',
                grossValue: '-61.50',
              }),
            ],
          },
        }),
      }),
    );

    await app.close();
  });
});

describe('POST /companies/:companyId/invoices/:id/submit-ksef', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('answers 409 without leaking storage details when a KOR invoice has no stored XML', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64));
    const invoiceFindUnique = vi.fn(async () => ({
      id: 'invoice-1',
      companyId: 'company-1',
      environment: 'TEST',
      status: 'ISSUED',
      invoiceType: 'KOR',
      invoiceNumber: 'KOR/2026/01',
      ksefStates: [],
    }));
    const prisma = {
      companyMembership: { findUnique: vi.fn(async () => ({ companyId: 'company-1', userId: 'user-1', role: 'ADMIN' })) },
      invoice: { findUnique: invoiceFindUnique },
      fileRecord: {
        findFirst: vi.fn(async () => ({ path: '/srv/private/storage/missing.xml', checksum: 'a'.repeat(64), sizeBytes: 1 })),
      },
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    const token = signAccessToken(app, {
      sub: 'user-1',
      email: 'test@example.com',
      name: 'Test User',
    });

    const response = await app.inject({
      method: 'POST',
      url: '/companies/company-1/invoices/invoice-1/submit-ksef',
      cookies: { auth_token: token },
      headers: { 'x-ksef-environment': 'TEST', origin: 'http://localhost:3000' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().message).toBe(
      'Issued XML of invoice invoice-1 cannot be submitted to KSeF: stored file missing'
    );
    expect(invoiceFindUnique).toHaveBeenCalledTimes(1);

    await app.close();
  });
});

describe('GET /companies/:companyId/invoices', () => {
  const requestList = async (query: string, aggregateSum: { toFixed: (digits: number) => string } | null) => {
    const invoiceCount = vi.fn(async () => 0);
    const invoiceFindMany = vi.fn(async () => []);
    const invoiceAggregate = vi.fn(async () => ({ _sum: { totalGross: aggregateSum } }));
    const prisma = {
      companyMembership: { findUnique: vi.fn(async () => ({ companyId: 'company-1', userId: 'user-1', role: 'ADMIN' })) },
      invoice: { count: invoiceCount, findMany: invoiceFindMany, aggregate: invoiceAggregate },
      company: { findUnique: vi.fn(async () => ({ ksefEnv: 'TEST' })) },
    } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    const authToken = signAccessToken(app, {
      sub: 'user-1', email: 'test@example.com', name: 'Test User',
    });
    const response = await app.inject({
      method: 'GET',
      url: `/companies/company-1/invoices?${query}`,
      headers: { 'x-ksef-environment': 'TEST', origin: 'http://localhost:3000' },
      cookies: { auth_token: authToken },
    });
    await app.close();
    return { response, invoiceCount, invoiceAggregate };
  };

  it('keeps the not_submitted OR and the search OR side by side under AND', async () => {
    const { response, invoiceCount } = await requestList('ksefStatus=not_submitted&search=Acme%20123', null);

    expect(response.statusCode).toBe(200);
    expect(invoiceCount).toHaveBeenCalledWith({
      where: {
        companyId: 'company-1',
        environment: 'TEST',
        AND: [
          {
            OR: [
              { ksefStates: { none: { environment: 'TEST' } } },
              { ksefStates: { some: { environment: 'TEST', status: 'NOT_SENT' } } },
            ],
          },
          {
            OR: [
              { invoiceNumber: { contains: 'Acme 123', mode: 'insensitive' } },
              { contractor: { name: { contains: 'Acme 123', mode: 'insensitive' } } },
              { contractor: { nip: { startsWith: '123' } } },
              { ksefStates: { some: { environment: 'TEST', ksefReference: { contains: 'Acme 123' } } } },
            ],
          },
        ],
      },
    });
  });

  it('filters issueMonth to the UTC month range and omits the NIP clause for digitless search and escapes LIKE wildcards', async () => {
    const { invoiceCount } = await requestList('issueMonth=2026-12&search=%25_', null);

    expect(invoiceCount).toHaveBeenCalledWith({
      where: {
        companyId: 'company-1',
        environment: 'TEST',
        AND: [
          {},
          {
            OR: [
              { invoiceNumber: { contains: '\\%\\_', mode: 'insensitive' } },
              { contractor: { name: { contains: '\\%\\_', mode: 'insensitive' } } },
              { ksefStates: { some: { environment: 'TEST', ksefReference: { contains: '\\%\\_' } } } },
            ],
          },
          { issueDate: { gte: new Date('2026-12-01T00:00:00.000Z'), lt: new Date('2027-01-01T00:00:00.000Z') } },
        ],
      },
    });
  });

  it('returns totalGross as a decimal string aggregated over the filtered set', async () => {
    const { response, invoiceAggregate } = await requestList('issueMonth=2026-05', { toFixed: () => '1230.50' });

    expect(response.json()).toEqual({ data: [], total: 0, page: 1, limit: 20, totalGross: '1230.50' });
    expect(invoiceAggregate).toHaveBeenCalledWith({
      where: expect.objectContaining({ companyId: 'company-1' }),
      _sum: { totalGross: true },
    });
  });

  it('returns 0.00 totalGross for an empty set and rejects an invalid issueMonth', async () => {
    const empty = await requestList('page=1', null);
    const invalid = await requestList('issueMonth=2026-13', null);

    expect(empty.response.json()).toMatchObject({ totalGross: '0.00' });
    expect(invalid.response.statusCode).toBe(400);
  });
});
