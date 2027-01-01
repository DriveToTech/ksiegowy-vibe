import { Prisma, type PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  dashboardSummarySchema,
  incomingInvoiceDetailSchema,
  incomingInvoiceListResponseSchema,
  invoiceDetailSchema,
  invoiceListResponseSchema,
  ksefIncomingSyncResultSchema,
  ksefQueueEntrySchema,
  ksefStatusResponseSchema,
  ksefSubmitResponseSchema,
  sendInvoiceEmailResponseSchema,
  uploadedIncomingInvoiceSchema,
} from '@ksiegowy/types';
import { buildApp } from '../app.js';
import type { AccessTokenPayload } from '../lib/auth-config.js';
import { IncomingInvoiceReviewService } from '../services/incoming-invoice-review.service.js';
import { IncomingInvoiceUploadService } from '../services/incoming-invoice-upload.service.js';
import { InvoiceCorrectionService } from '../services/invoice-correction.service.js';
import { InvoiceDraftService } from '../services/invoice-draft.service.js';
import { InvoiceEmailService } from '../services/invoice-email.service.js';
import { InvoiceIssuanceService } from '../services/invoice-issuance.service.js';
import { InvoiceKsefLifecycleService } from '../services/invoice-ksef-lifecycle.service.js';
import { InvoicePaymentService } from '../services/invoice-payment.service.js';
import { authConfig, householdDatabase } from './tenant-isolation-fixtures.js';

// The real route responses must satisfy the shared DTOs exactly: a key the schema lacks is stripped by
// Zod and fails the equality, a key the route drops fails the parse.

vi.mock('../services/ksef-incoming.service.js', () => ({
  syncIncomingInvoicesFromKsef: vi.fn(async () => ({ syncId: 'sync-1', created: 1, linked: 0, skipped: 2 })),
}));

interface ContractSchema {
  safeParse(payload: unknown): unknown;
}

const createdAt = new Date('2026-05-01T08:00:00.000Z');
const amount = new Prisma.Decimal('123.45');

// A legacy row: every nullable column empty, and a line rate no request can send any more.
const storedInvoice = () => ({
  id: 'invoice-1', companyId: 'company-1', environment: 'TEST' as const, contractorId: null, invoiceNumber: null,
  status: 'ISSUING' as const, invoiceType: 'VAT' as const, issueDate: createdAt, saleDate: null, placeOfIssue: 'Warsaw',
  sellerName: null, sellerNip: null, buyerName: null, buyerNip: null, totalNet: amount, totalVat: amount,
  totalGross: amount, paymentReceived: amount, paymentMethod: 'OTHER' as const, paymentDueDate: null, currency: 'PLN',
  notes: null, correctedInvoiceNumber: null, correctionMode: null, correctionReason: null, correctionImpactType: null,
  correctedInvoice: null, ksefStates: [], issuedAt: null, createdAt, updatedAt: createdAt, contractor: null,
  lines: [{
    id: 'line-1', position: 1, name: 'Work', unit: null, quantity: amount, unitNetPrice: amount, vatRate: '22',
    netValue: amount, vatValue: amount, grossValue: amount,
  }],
  vatBreakdown: [{ id: 'vat-1', vatRate: '22', netAmount: amount, vatAmount: amount }],
});

const correctionInvoice = () => ({
  ...storedInvoice(),
  status: 'ISSUED' as const,
  invoiceType: 'KOR' as const,
  contractorId: 'contractor-1',
  contractor: { id: 'contractor-1', name: 'Buyer', nip: null },
  correctionMode: 'FORMAL' as const,
  correctedInvoice: { id: 'invoice-0', invoiceNumber: null, issueDate: createdAt, ksefReference: null, ksefStates: [] },
  ksefStates: [{ status: 'OFFLINE_QUEUED', ksefReference: 'KSEF-1' }],
  issuedAt: createdAt,
});

const storedIncomingInvoice = () => ({
  id: 'incoming-1', companyId: 'company-1', environment: 'TEST' as const, contractorId: null, status: 'KSEF_SYNCED' as const,
  sellerName: null, sellerNip: null, sellerAddress: null, buyerName: null, buyerNip: null, invoiceNumber: null,
  issueDate: null, saleDate: null, totalNet: null, totalVat: null, totalGross: null, currency: null,
  paymentMethod: '6', dueDate: null, bankAccount: null, notes: null, ocrConfidence: null, ocrModel: null,
  ocrError: null, ksefReference: null, ksefEnvironment: null, confirmedAt: null, createdAt, updatedAt: createdAt,
  contractor: null,
  fileRecords: [{ id: 'file-1', type: 'incoming_scan', mimeType: 'application/pdf', sizeBytes: 10, createdAt }],
});

const request = async (
  prismaMocks: Record<string, unknown>,
  options: { method: 'GET' | 'POST' | 'PUT'; url: string; payload?: object },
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
    url: `/companies/company-1${options.url}`,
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

describe('outgoingInvoiceRoutes()', () => {
  it('serves the invoice list and details that satisfy the shared contract', async () => {
    const prismaMocks = (invoice: object) => ({
      invoice: {
        count: vi.fn(async () => 1),
        aggregate: vi.fn(async () => ({ _sum: { totalGross: null } })),
        findMany: vi.fn(async () => [invoice]),
        findUnique: vi.fn(async () => invoice),
      },
    });
    await expectContract(invoiceListResponseSchema, prismaMocks(correctionInvoice()), { method: 'GET', url: '/invoices' });
    await expectContract(invoiceDetailSchema, prismaMocks(storedInvoice()), { method: 'GET', url: '/invoices/invoice-1' });
    await expectContract(invoiceDetailSchema, prismaMocks(correctionInvoice()), { method: 'GET', url: '/invoices/invoice-1' });
  });

  it('serves every invoice mutation with the detail contract', async () => {
    const invoice = correctionInvoice() as never;
    vi.spyOn(InvoiceDraftService.prototype, 'createDraft').mockResolvedValue(invoice);
    vi.spyOn(InvoiceDraftService.prototype, 'updateDraft').mockResolvedValue(invoice);
    vi.spyOn(InvoiceDraftService.prototype, 'revertToDraft').mockResolvedValue(invoice);
    vi.spyOn(InvoiceIssuanceService.prototype, 'issueInvoice').mockResolvedValue(invoice);
    vi.spyOn(InvoicePaymentService.prototype, 'recordPayment').mockResolvedValue(invoice);
    vi.spyOn(InvoiceCorrectionService.prototype, 'createCorrection')
      .mockResolvedValue({ correction: invoice, wasAlreadyCreated: false });
    vi.spyOn(InvoiceEmailService.prototype, 'sendInvoiceEmail').mockResolvedValue({ emailId: 'email-1' });
    const draft = { issueDate: '2026-05-01', lines: [{ position: 1, name: 'Work', quantity: '1', unitNetPrice: '1', vatRate: '23' }] };

    await expectContract(invoiceDetailSchema, {}, { method: 'POST', url: '/invoices', payload: draft });
    await expectContract(invoiceDetailSchema, {}, { method: 'PUT', url: '/invoices/invoice-1', payload: draft });
    await expectContract(invoiceDetailSchema, {}, { method: 'POST', url: '/invoices/invoice-1/revert-to-draft' });
    await expectContract(invoiceDetailSchema, {}, { method: 'POST', url: '/invoices/invoice-1/issue' });
    await expectContract(invoiceDetailSchema, {}, { method: 'POST', url: '/invoices/invoice-1/payment', payload: { amount: '1' } });
    await expectContract(invoiceDetailSchema, {}, { method: 'POST', url: '/invoices/invoice-1/correct', payload: {} });
    await expectContract(sendInvoiceEmailResponseSchema, {}, { method: 'POST', url: '/invoices/invoice-1/send-email' });
  });
});

describe('ksefRoutes()', () => {
  it('serves submission, status and queue responses that satisfy the shared contract', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'test-key');
    vi.spyOn(InvoiceKsefLifecycleService.prototype, 'submitInvoice')
      .mockResolvedValue({ referenceNumber: 'reference-1', sessionReferenceNumber: 'session-1', submissionId: 'submission-1' });
    vi.spyOn(InvoiceKsefLifecycleService.prototype, 'pollLatestSubmission').mockResolvedValue({ status: 'pending' });
    vi.spyOn(InvoiceKsefLifecycleService.prototype, 'reconcileSubmission')
      .mockResolvedValue({ status: 'accepted', ksefReferenceNumber: 'KSEF-1' });
    const queuedState = {
      status: 'OFFLINE_QUEUED',
      lastSubmission: null,
      invoice: { id: 'invoice-1', invoiceNumber: null, issueDate: createdAt, totalGross: amount, currency: 'PLN', updatedAt: createdAt },
    };
    const url = '/invoices/invoice-1';

    // The route strips sessionReferenceNumber, so the equality holds without it.
    await expectContract(ksefSubmitResponseSchema, {}, { method: 'POST', url: `${url}/submit-ksef` });
    await expectContract(ksefStatusResponseSchema, {}, { method: 'GET', url: `${url}/ksef-status` });
    await expectContract(ksefStatusResponseSchema, {}, {
      method: 'POST', url: `${url}/ksef-reconcile`, payload: { sessionReferenceNumber: 'session-1', referenceNumber: 'reference-1' },
    });
    await expectContract(ksefQueueEntrySchema.array(), { invoiceKsefState: { findMany: vi.fn(async () => [queuedState]) } }, {
      method: 'GET', url: '/ksef/queue',
    });
    vi.unstubAllEnvs();
  });
});

describe('incomingInvoiceRoutes()', () => {
  it('serves incoming invoices that satisfy the shared contract', async () => {
    const invoice = storedIncomingInvoice() as never;
    vi.spyOn(IncomingInvoiceReviewService.prototype, 'confirmInvoice').mockResolvedValue(invoice);
    const prismaMocks = {
      incomingInvoice: {
        count: vi.fn(async () => 1),
        findMany: vi.fn(async () => [storedIncomingInvoice()]),
        findUnique: vi.fn(async () => storedIncomingInvoice()),
      },
    };

    await expectContract(incomingInvoiceListResponseSchema, prismaMocks, { method: 'GET', url: '/incoming' });
    await expectContract(incomingInvoiceDetailSchema, prismaMocks, { method: 'GET', url: '/incoming/incoming-1' });
    await expectContract(incomingInvoiceDetailSchema, {}, { method: 'POST', url: '/incoming/incoming-1/confirm', payload: {} });
    await expectContract(ksefIncomingSyncResultSchema, {}, {
      method: 'POST', url: '/incoming/ksef-sync', payload: { dateFrom: '2026-05-01', dateTo: '2026-05-31' },
    });
  });

  it('serves an upload response that satisfies the shared contract', async () => {
    vi.spyOn(IncomingInvoiceUploadService.prototype, 'uploadInvoice').mockResolvedValue(storedIncomingInvoice() as never);
    const prisma = { companyMembership: { findUnique: async () => ({ role: 'ADMIN' }) } } as unknown as PrismaClient;
    const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
    const authToken = (app.jwt as unknown as { access: { sign: (value: object) => string } }).access
      .sign({ sub: 'admin-1', email: 'admin@example.com', name: 'Admin' });

    const response = await app.inject({
      method: 'POST',
      url: '/companies/company-1/incoming',
      cookies: { auth_token: authToken },
      headers: {
        origin: 'http://localhost:3000', 'x-ksef-environment': 'TEST', 'content-type': 'multipart/form-data; boundary=edge',
      },
      payload: '--edge\r\nContent-Disposition: form-data; name="file"; filename="scan.pdf"\r\nContent-Type: application/pdf\r\n\r\nscan\r\n--edge--\r\n',
    });
    await app.close();

    expect(response.statusCode).toBe(201);
    expect(uploadedIncomingInvoiceSchema.safeParse(response.json())).toEqual({ success: true, data: response.json() });
  });
});

describe('dashboardSummaryRoutes()', () => {
  it('serves a summary that satisfies the shared contract', async () => {
    const recent = {
      id: 'invoice-1', companyId: 'company-1', environment: 'TEST', contractorId: null, invoiceNumber: null, status: 'DRAFT',
      invoiceType: 'VAT', issueDate: createdAt, totalNet: amount, totalVat: amount, totalGross: amount, currency: 'PLN',
      ksefStates: [], issuedAt: null, createdAt, updatedAt: createdAt, contractor: null,
    };
    const prismaMocks = {
      invoice: {
        count: vi.fn(async () => 1),
        findMany: vi.fn(async ({ take }: { take?: number }) => (take ? [recent] : [])),
      },
      invoiceKsefState: { groupBy: vi.fn(async () => []) },
      incomingInvoice: { count: vi.fn(async () => 0) },
      contractor: { count: vi.fn(async () => 0) },
    };

    await expectContract(dashboardSummarySchema, prismaMocks, { method: 'GET', url: '/dashboard-summary' });
  });
});
