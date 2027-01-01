import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app.js';
import type { BuildAppOptions } from '../../app.js';
import type { AuthConfig } from '../../lib/auth-config.js';

const authConfig: AuthConfig = {
  nodeEnv: 'test',
  jwt: { accessSecret: 'test-access-secret', refreshSecret: 'test-refresh-secret', accessTtl: '15m', refreshTtl: '30d' },
  cookies: { accessTokenName: 'auth_token', refreshTokenName: 'refresh_token', accessMaxAgeSeconds: 900, refreshMaxAgeSeconds: 2592000, secure: false, sameSite: 'lax', path: '/' },
  google: { enabled: false, missingEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'], providedEnv: [] },
};

const original = {
  id: 'invoice-1',
  companyId: 'company-1',
  environment: 'TEST',
  contractorId: 'contractor-1',
  invoiceNumber: 'FV/1/2026',
  paymentMethod: 'BANK_TRANSFER',
  currency: 'PLN',
  totalNet: '100',
  totalVat: '23',
  totalGross: '123',
  lines: [],
  vatBreakdown: [],
  ksefStates: [{ status: 'ACCEPTED', ksefReference: 'KSEF-1' }],
};

const correction = {
  ...original,
  id: 'correction-1',
  invoiceNumber: null,
  status: 'DRAFT',
  invoiceType: 'KOR',
  issueDate: new Date('2026-05-02T00:00:00.000Z'),
  saleDate: null,
  placeOfIssue: 'Warsaw',
  sellerName: null,
  sellerNip: null,
  buyerName: null,
  buyerNip: null,
  totalNet: '-100',
  totalVat: '-23',
  totalGross: '-123',
  paymentReceived: '0',
  paymentDueDate: null,
  notes: 'Korekta faktury FV/1/2026',
  correctedInvoiceNumber: null,
  correctionMode: 'CANCELLATION',
  correctionReason: null,
  correctionImpactType: null,
  correctedInvoice: null,
  ksefStates: [],
  issuedAt: null,
  createdAt: new Date('2026-05-02T08:00:00.000Z'),
  updatedAt: new Date('2026-05-02T08:00:00.000Z'),
};

const correctionBody = {
  id: 'correction-1',
  companyId: 'company-1',
  environment: 'TEST',
  contractorId: 'contractor-1',
  invoiceNumber: null,
  status: 'DRAFT',
  invoiceType: 'KOR',
  issueDate: '2026-05-02',
  saleDate: null,
  placeOfIssue: 'Warsaw',
  sellerName: null,
  sellerNip: null,
  buyerName: null,
  buyerNip: null,
  totalNet: '-100',
  totalVat: '-23',
  totalGross: '-123',
  paymentReceived: '0',
  paymentMethod: 'BANK_TRANSFER',
  paymentDueDate: null,
  currency: 'PLN',
  notes: 'Korekta faktury FV/1/2026',
  correctedInvoiceNumber: null,
  correctionMode: 'CANCELLATION',
  correctionReason: null,
  correctionImpactType: null,
  correctedInvoice: null,
  ksefStatus: 'not_submitted',
  ksefReference: null,
  issuedAt: null,
  createdAt: '2026-05-02T08:00:00.000Z',
  updatedAt: '2026-05-02T08:00:00.000Z',
  lines: [],
  vatBreakdown: [],
};

const postCorrection = async (invoice: object, existingCorrection: object | null = null) => {
  const transactionClient = {
    invoice: { findUnique: vi.fn().mockResolvedValue(existingCorrection), create: vi.fn().mockResolvedValue(correction) },
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'invoice-1' }]),
  };
  const prisma = Builder<PrismaClient>()
    .companyMembership({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1', userId: 'user-1', role: 'ADMIN' }) } as never)
    .invoice({ findUnique: vi.fn().mockResolvedValue(invoice) } as never)
    .$transaction(vi.fn((callback: (client: unknown) => unknown) => callback(transactionClient)) as never)
    .$disconnect(vi.fn() as never)
    .build();
  const app = await buildApp({
    logger: false,
    prismaClient: prisma,
    householdDatabaseClient: { $disconnect: vi.fn() } as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>,
    authConfig,
  });
  const token = (app.jwt as unknown as { access: { sign: (value: object) => string } }).access.sign({ sub: 'user-1', email: 'test@example.com', name: 'Test User' });

  const response = await app.inject({
    method: 'POST',
    url: '/companies/company-1/invoices/invoice-1/correct',
    cookies: { auth_token: token },
    headers: { 'x-ksef-environment': 'TEST', origin: 'http://localhost:3000' },
    payload: {},
  });
  await app.close();

  return response;
};

describe('POST /companies/:companyId/invoices/:id/correct', () => {
  it('answers 201 with the new correction draft', async () => {
    const response = await postCorrection(original);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(correctionBody);
  });

  it('answers 200 with the existing draft on a repeated request', async () => {
    const response = await postCorrection(original, correction);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(correctionBody);
  });

  it('answers 409 without a code for an invoice not accepted by KSeF', async () => {
    const response = await postCorrection({ ...original, ksefStates: [] });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Only invoices accepted by KSeF can be corrected (current KSeF status: NOT_SENT)',
    });
  });

  it.each([
    ['company', { companyId: 'company-2' }],
    ['environment', { environment: 'PRODUCTION' }],
  ])('answers 404 for an invoice of another %s', async (_label, override) => {
    const response = await postCorrection({ ...original, ...override });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'Invoice not found' });
  });
});
