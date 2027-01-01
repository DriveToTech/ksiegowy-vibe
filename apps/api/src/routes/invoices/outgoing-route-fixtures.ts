import type { PrismaClient } from '@prisma/client';
import { buildApp, type BuildAppOptions } from '../../app.js';
import type { AuthConfig } from '../../lib/auth-config.js';

const authConfig: AuthConfig = {
  nodeEnv: 'test',
  jwt: { accessSecret: 'test-access-secret', refreshSecret: 'test-refresh-secret', accessTtl: '15m', refreshTtl: '30d' },
  cookies: { accessTokenName: 'auth_token', refreshTokenName: 'refresh_token', accessMaxAgeSeconds: 900, refreshMaxAgeSeconds: 2592000, secure: false, sameSite: 'lax', path: '/' },
  google: { enabled: false, missingEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'], providedEnv: [] },
};

export const storedInvoice = {
  id: 'invoice-1',
  companyId: 'company-1',
  environment: 'TEST',
  contractorId: 'contractor-1',
  invoiceNumber: 'FV/1/2026',
  status: 'ISSUED',
  invoiceType: 'VAT',
  issueDate: new Date('2026-05-01T00:00:00.000Z'),
  saleDate: null,
  placeOfIssue: 'Warsaw',
  sellerName: null,
  sellerNip: null,
  buyerName: null,
  buyerNip: null,
  totalNet: '100',
  totalVat: '23',
  totalGross: '123',
  paymentReceived: '0',
  paymentMethod: 'BANK_TRANSFER',
  paymentDueDate: null,
  currency: 'PLN',
  notes: null,
  correctionReason: null,
  correctionImpactType: null,
  correctedInvoice: null,
  ksefStates: [],
  issuedAt: null,
  createdAt: new Date('2026-05-01T08:00:00.000Z'),
  updatedAt: new Date('2026-05-01T08:00:00.000Z'),
  lines: [],
  vatBreakdown: [],
};

export const invoiceBody = {
  id: 'invoice-1',
  companyId: 'company-1',
  environment: 'TEST',
  contractorId: 'contractor-1',
  invoiceNumber: 'FV/1/2026',
  status: 'ISSUED',
  invoiceType: 'VAT',
  issueDate: '2026-05-01',
  saleDate: null,
  placeOfIssue: 'Warsaw',
  sellerName: null,
  sellerNip: null,
  buyerName: null,
  buyerNip: null,
  totalNet: '100',
  totalVat: '23',
  totalGross: '123',
  paymentReceived: '0',
  paymentMethod: 'BANK_TRANSFER',
  paymentDueDate: null,
  currency: 'PLN',
  notes: null,
  correctedInvoiceNumber: null,
  correctionMode: null,
  correctionReason: null,
  correctionImpactType: null,
  correctedInvoice: null,
  ksefStatus: 'not_submitted',
  ksefReference: null,
  issuedAt: null,
  createdAt: '2026-05-01T08:00:00.000Z',
  updatedAt: '2026-05-01T08:00:00.000Z',
  lines: [],
  vatBreakdown: [],
};

/** Sends an authenticated ADMIN request for company-1 in the TEST environment. */
export const requestOutgoingInvoiceRoute = async (
  prismaModels: object,
  request: { method: 'GET' | 'POST' | 'PUT'; path: string; payload?: object },
) => {
  const prisma = {
    companyMembership: { findUnique: async () => ({ companyId: 'company-1', userId: 'user-1', role: 'ADMIN' }) },
    ...prismaModels,
  } as unknown as PrismaClient;
  const application = await buildApp({
    logger: false,
    prismaClient: prisma,
    householdDatabaseClient: { $disconnect: async () => undefined } as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>,
    authConfig,
  });
  const token = (application.jwt as unknown as { access: { sign: (value: object) => string } }).access.sign({ sub: 'user-1', email: 'test@example.com', name: 'Test User' });

  const response = await application.inject({
    method: request.method,
    url: `/companies/company-1/invoices${request.path}`,
    cookies: { auth_token: token },
    headers: { 'x-ksef-environment': 'TEST', origin: 'http://localhost:3000' },
    ...(request.payload ? { payload: request.payload } : {}),
  });
  await application.close();

  return response;
};
