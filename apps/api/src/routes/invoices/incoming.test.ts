import { Prisma, type IncomingInvoice } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import { buildMembershipLookup, buildTestApplication, companyAId, companyBId, mutationHeaders, signAccessToken } from '../tenant-isolation-fixtures.js';

const buildIncomingInvoice = (overrides: Partial<IncomingInvoice> = {}) =>
  Builder<IncomingInvoice>({
    id: 'incoming-1',
    companyId: companyAId,
    environment: 'TEST',
    contractorId: null,
    status: 'OCR_DONE',
    sellerName: 'Seller Ltd',
    sellerNip: null,
    sellerAddress: null,
    buyerName: null,
    buyerNip: null,
    invoiceNumber: 'FV/9/2026',
    issueDate: new Date('2026-03-01T00:00:00.000Z'),
    saleDate: null,
    totalNet: new Prisma.Decimal('100.00'),
    totalVat: new Prisma.Decimal('23.00'),
    totalGross: new Prisma.Decimal('123.00'),
    currency: 'PLN',
    paymentMethod: null,
    dueDate: null,
    bankAccount: null,
    notes: null,
    ocrConfidence: null,
    ocrModel: null,
    ocrError: null,
    ksefEnvironment: null,
    ksefReference: null,
    confirmedAt: null,
    createdAt: new Date('2026-03-01T10:00:00.000Z'),
    updatedAt: new Date('2026-03-01T10:00:00.000Z'),
    ...overrides
  }).build();

const serializedDetail = (overrides: Record<string, unknown> = {}) => ({
  id: 'incoming-1',
  companyId: companyAId,
  environment: 'TEST',
  contractorId: null,
  status: 'OCR_DONE',
  sellerName: 'Seller Ltd',
  sellerNip: null,
  sellerAddress: null,
  buyerName: null,
  buyerNip: null,
  invoiceNumber: 'FV/9/2026',
  issueDate: '2026-03-01',
  saleDate: null,
  totalNet: '100',
  totalVat: '23',
  totalGross: '123',
  currency: 'PLN',
  paymentMethod: null,
  dueDate: null,
  bankAccount: null,
  notes: null,
  ocrConfidence: null,
  ocrModel: null,
  ocrError: null,
  ksefReference: null,
  ksefEnvironment: null,
  confirmedAt: null,
  createdAt: '2026-03-01T10:00:00.000Z',
  updatedAt: '2026-03-01T10:00:00.000Z',
  contractor: null,
  fileRecords: [],
  ...overrides
});

const incomingUrl = (companyId: string, suffix = '') => `/companies/${companyId}/incoming${suffix}`;

describe('GET /companies/:companyId/incoming', () => {
  it('returns 401 without a token', async () => {
    const application = await buildTestApplication({});

    const response = await application.inject({ method: 'GET', url: incomingUrl(companyAId) });

    expect(response.statusCode).toBe(401);
    await application.close();
  });

  it('returns 404 for another tenant without counting or listing invoices', async () => {
    const findMany = vi.fn();
    const count = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, incomingInvoice: { findMany, count } });

    const response = await application.inject({ method: 'GET', url: incomingUrl(companyBId), cookies: { auth_token: signAccessToken(application) } });

    expect(response.statusCode).toBe(404);
    expect(findMany).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
    await application.close();
  });

  it('lists only invoices of the member company in the selected environment', async () => {
    const findMany = vi.fn(async () => [{ ...buildIncomingInvoice(), contractor: null }]);
    const count = vi.fn(async () => 1);
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, incomingInvoice: { findMany, count } });

    const response = await application.inject({
      method: 'GET',
      url: incomingUrl(companyAId, '?status=OCR_DONE'),
      headers: { 'x-ksef-environment': 'TEST' },
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: [
        {
          id: 'incoming-1',
          companyId: companyAId,
          environment: 'TEST',
          contractorId: null,
          status: 'OCR_DONE',
          sellerName: 'Seller Ltd',
          sellerNip: null,
          invoiceNumber: 'FV/9/2026',
          issueDate: '2026-03-01',
          totalGross: '123',
          currency: 'PLN',
          ocrError: null,
          ksefEnvironment: null,
          createdAt: '2026-03-01T10:00:00.000Z',
          updatedAt: '2026-03-01T10:00:00.000Z',
          contractor: null
        }
      ],
      total: 1,
      page: 1,
      limit: 20
    });
    expect(count).toHaveBeenCalledWith({ where: { companyId: companyAId, environment: 'TEST', status: 'OCR_DONE' } });
    expect(findMany).toHaveBeenCalledWith({
      where: { companyId: companyAId, environment: 'TEST', status: 'OCR_DONE' },
      orderBy: [{ issueDate: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      skip: 0,
      take: 20,
      select: {
        id: true, companyId: true, environment: true, contractorId: true, status: true,
        sellerName: true, sellerNip: true, invoiceNumber: true,
        issueDate: true, totalGross: true, currency: true, ocrError: true,
        ksefReference: true, ksefEnvironment: true, createdAt: true, updatedAt: true,
        contractor: { select: { id: true, name: true, nip: true } }
      }
    });
    await application.close();
  });
});

describe('GET /companies/:companyId/incoming/:id', () => {
  const getDetail = (application: Awaited<ReturnType<typeof buildTestApplication>>) =>
    application.inject({
      method: 'GET',
      url: incomingUrl(companyAId, '/incoming-1'),
      headers: { 'x-ksef-environment': 'TEST' },
      cookies: { auth_token: signAccessToken(application) }
    });

  it('returns 404 when the invoice belongs to another company', async () => {
    const findUnique = vi.fn(async () => ({ ...buildIncomingInvoice({ companyId: companyBId }), contractor: null, fileRecords: [] }));
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, incomingInvoice: { findUnique } });

    const response = await getDetail(application);

    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe('Incoming invoice not found');
    await application.close();
  });

  it('returns 404 when the invoice belongs to the other KSeF environment', async () => {
    const findUnique = vi.fn(async () => ({ ...buildIncomingInvoice({ environment: 'PRODUCTION' }), contractor: null, fileRecords: [] }));
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, incomingInvoice: { findUnique } });

    const response = await getDetail(application);

    expect(response.statusCode).toBe(404);
    await application.close();
  });

  it('returns the full invoice detail of the member company', async () => {
    const findUnique = vi.fn(async () => ({
      ...buildIncomingInvoice(),
      contractor: null,
      fileRecords: [{ id: 'file-1', type: 'incoming_scan', mimeType: 'application/pdf', sizeBytes: 10, createdAt: new Date('2026-03-01T10:00:00.000Z') }]
    }));
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, incomingInvoice: { findUnique } });

    const response = await getDetail(application);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(
      serializedDetail({ fileRecords: [{ id: 'file-1', type: 'incoming_scan', mimeType: 'application/pdf', sizeBytes: 10, createdAt: '2026-03-01T10:00:00.000Z' }] })
    );
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'incoming-1' },
      include: {
        contractor: { select: { id: true, name: true, nip: true } },
        fileRecords: { select: { id: true, type: true, mimeType: true, sizeBytes: true, createdAt: true } }
      }
    });
    await application.close();
  });
});

describe('GET /companies/:companyId/incoming/:id/ocr-status', () => {
  it('returns 401 without a token', async () => {
    const application = await buildTestApplication({});

    const response = await application.inject({ method: 'GET', url: incomingUrl(companyAId, '/incoming-1/ocr-status') });

    expect(response.statusCode).toBe(401);
    await application.close();
  });

  it('returns 404 for another tenant before opening the event stream', async () => {
    const findUnique = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, incomingInvoice: { findUnique } });

    const response = await application.inject({
      method: 'GET',
      url: incomingUrl(companyBId, '/incoming-1/ocr-status'),
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(404);
    expect(findUnique).not.toHaveBeenCalled();
    await application.close();
  });
});

describe('POST /companies/:companyId/incoming (upload)', () => {
  it('returns 403 for a VIEWER and creates no invoice', async () => {
    const create = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, incomingInvoice: { create } });

    const response = await application.inject({
      method: 'POST',
      url: incomingUrl(companyAId),
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(403);
    expect(create).not.toHaveBeenCalled();
    await application.close();
  });
});

describe('POST /companies/:companyId/incoming/:id/confirm', () => {
  const confirm = (application: Awaited<ReturnType<typeof buildTestApplication>>, headers: Record<string, string> = mutationHeaders, payload: object = {}) =>
    application.inject({
      method: 'POST',
      url: incomingUrl(companyAId, '/incoming-1/confirm'),
      headers,
      cookies: { auth_token: signAccessToken(application) },
      payload
    });

  it('returns 403 for a VIEWER', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, incomingInvoice: { update } });

    const response = await confirm(application);

    expect(response.statusCode).toBe(403);
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 400 without an explicit KSeF environment header', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, incomingInvoice: { update } });

    const response = await confirm(application, { origin: 'http://localhost:3000' });

    expect(response.statusCode).toBe(400);
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the invoice belongs to another company and does not update it', async () => {
    const update = vi.fn();
    const findUnique = vi.fn(async () => buildIncomingInvoice({ companyId: companyBId }));
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, incomingInvoice: { findUnique, update } });

    const response = await confirm(application);

    expect(response.statusCode).toBe(404);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'incoming-1' } });
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the supplied contractor belongs to another company and does not update the invoice', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ADMIN') },
      incomingInvoice: { findUnique: vi.fn(async () => buildIncomingInvoice()), update },
      contractor: { findUnique: vi.fn(async () => ({ companyId: companyBId })) }
    });

    const response = await confirm(application, mutationHeaders, { contractorId: 'contractor-of-company-b' });

    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe('Contractor not found');
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('confirms an invoice of the member company and returns the full detail', async () => {
    const confirmedAt = new Date('2026-03-02T00:00:00.000Z');
    const update = vi.fn(async () => ({ ...buildIncomingInvoice({ status: 'CONFIRMED', confirmedAt, notes: 'Checked' }), contractor: null, fileRecords: [] }));
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') },
      incomingInvoice: { findUnique: vi.fn(async () => buildIncomingInvoice()), update }
    });

    const response = await confirm(application, mutationHeaders, { notes: 'Checked' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(serializedDetail({ status: 'CONFIRMED', confirmedAt: confirmedAt.toISOString(), notes: 'Checked' }));
    expect(update).toHaveBeenCalledWith({
      where: { id: 'incoming-1' },
      data: { status: 'CONFIRMED', confirmedAt: expect.any(Date), contractorId: null, notes: 'Checked' },
      include: {
        contractor: { select: { id: true, name: true, nip: true } },
        fileRecords: { select: { id: true, type: true, mimeType: true, sizeBytes: true, createdAt: true } }
      }
    });
    await application.close();
  });
});

describe('POST /companies/:companyId/incoming/:id/reject', () => {
  const reject = (application: Awaited<ReturnType<typeof buildTestApplication>>) =>
    application.inject({
      method: 'POST',
      url: incomingUrl(companyAId, '/incoming-1/reject'),
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) }
    });

  it('returns 403 for a VIEWER', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, incomingInvoice: { update } });

    const response = await reject(application);

    expect(response.statusCode).toBe(403);
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the invoice belongs to another company and does not update it', async () => {
    const update = vi.fn();
    const findUnique = vi.fn(async () => ({ companyId: companyBId, environment: 'TEST', status: 'OCR_DONE' }));
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, incomingInvoice: { findUnique, update } });

    const response = await reject(application);

    expect(response.statusCode).toBe(404);
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('rejects an invoice of the member company', async () => {
    const update = vi.fn(async () => buildIncomingInvoice({ status: 'REJECTED' }));
    const findUnique = vi.fn(async () => ({ companyId: companyAId, environment: 'TEST', status: 'OCR_DONE' }));
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') }, incomingInvoice: { findUnique, update } });

    const response = await reject(application);

    expect(response.statusCode).toBe(204);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'incoming-1' }, select: { companyId: true, environment: true, status: true } });
    expect(update).toHaveBeenCalledWith({ where: { id: 'incoming-1' }, data: { status: 'REJECTED' } });
    await application.close();
  });
});

describe('POST /companies/:companyId/incoming/ksef-sync', () => {
  const sync = (application: Awaited<ReturnType<typeof buildTestApplication>>, companyId: string) =>
    application.inject({
      method: 'POST',
      url: incomingUrl(companyId, '/ksef-sync'),
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) },
      payload: { dateFrom: '2026-01-01', dateTo: '2026-01-31' }
    });

  it('returns 403 for a VIEWER', async () => {
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') } });

    const response = await sync(application, companyAId);

    expect(response.statusCode).toBe(403);
    await application.close();
  });

  it('returns 404 for another tenant company', async () => {
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') } });

    const response = await sync(application, companyBId);

    expect(response.statusCode).toBe(404);
    await application.close();
  });
});
