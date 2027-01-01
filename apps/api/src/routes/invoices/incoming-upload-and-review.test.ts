import { Builder } from 'builder-pattern';
import type { IncomingInvoice } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMembershipLookup, buildTestApplication, companyAId, mutationHeaders, signAccessToken, type TestApplication } from '../tenant-isolation-fixtures.js';

const mocks = vi.hoisted(() => ({ saveFile: vi.fn(), startOcrPipeline: vi.fn(), syncIncomingInvoicesFromKsef: vi.fn() }));

vi.mock('../../services/storage/local-fs.js', async (importOriginal) => ({ ...(await importOriginal<object>()), saveFile: mocks.saveFile }));
vi.mock('../../services/ocr/process.js', () => ({ startOcrPipeline: mocks.startOcrPipeline }));
vi.mock('../../services/ksef-incoming.service.js', () => ({ syncIncomingInvoicesFromKsef: mocks.syncIncomingInvoicesFromKsef }));

const timestamp = new Date('2026-03-01T10:00:00.000Z');

const storedIncomingInvoice = (overrides: Partial<IncomingInvoice> = {}) =>
  Builder<IncomingInvoice>({
    id: 'incoming-1', companyId: companyAId, environment: 'TEST', contractorId: null, status: 'UPLOADED',
    sellerName: null, sellerNip: null, invoiceNumber: null, issueDate: null, saleDate: null, dueDate: null,
    totalNet: null, totalVat: null, totalGross: null, currency: null, ocrError: null, ksefReference: null,
    ksefEnvironment: null, confirmedAt: null, createdAt: timestamp, updatedAt: timestamp,
    ...overrides,
  }).build();

const buildApplication = (models: object) =>
  buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') }, ...models });

const send = (application: TestApplication, path: string, options: { payload?: string | Buffer | object; headers?: Record<string, string> } = {}) =>
  application.inject({
    method: 'POST',
    url: `/companies/${companyAId}/incoming${path}`,
    headers: { ...mutationHeaders, ...options.headers },
    cookies: { auth_token: signAccessToken(application) },
    ...(options.payload !== undefined ? { payload: options.payload } : {}),
  });

const upload = (application: TestApplication, mimeType: string, content: Buffer = Buffer.from('scan')) =>
  send(application, '', {
    headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
    payload: Buffer.concat([
      Buffer.from(`--boundary\r\nContent-Disposition: form-data; name="file"; filename="scan"\r\nContent-Type: ${mimeType}\r\n\r\n`),
      content,
      Buffer.from('\r\n--boundary--\r\n'),
    ]),
  });

describe('POST /companies/:companyId/incoming', () => {
  beforeEach(() => {
    mocks.saveFile.mockReset();
    mocks.startOcrPipeline.mockReset();
  });

  it('stores the file, starts OCR and returns the created invoice', async () => {
    mocks.saveFile.mockResolvedValue({});
    const create = vi.fn(async () => ({ ...storedIncomingInvoice(), contractor: null, fileRecords: [] }));
    const application = await buildApplication({ incomingInvoice: { create } });

    const response = await upload(application, 'application/pdf');

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      id: 'incoming-1', companyId: companyAId, environment: 'TEST', contractorId: null, status: 'UPLOADED',
      sellerName: null, sellerNip: null, invoiceNumber: null, issueDate: null, totalGross: null, currency: null,
      ocrError: null, ksefReference: null, ksefEnvironment: null,
      createdAt: timestamp.toISOString(), updatedAt: timestamp.toISOString(), contractor: null,
    });
    expect(create).toHaveBeenCalledWith({
      data: { companyId: companyAId, environment: 'TEST', status: 'UPLOADED' },
      include: { contractor: { select: { id: true, name: true, nip: true } }, fileRecords: true },
    });
    expect(mocks.saveFile).toHaveBeenCalledWith(expect.anything(), {
      companyId: companyAId, incomingInvoiceId: 'incoming-1', type: 'incoming_scan', ext: 'pdf',
      mimeType: 'application/pdf', data: Buffer.from('scan'), storageBase: './storage', environment: 'TEST',
    });
    expect(mocks.startOcrPipeline).toHaveBeenCalledWith(expect.anything(), 'incoming-1', expect.anything());
    await application.close();
  });

  it('deletes the invoice and does not start OCR when the file cannot be stored', async () => {
    mocks.saveFile.mockRejectedValue(new Error('disk full'));
    const remove = vi.fn(async () => undefined);
    const create = vi.fn(async () => ({ ...storedIncomingInvoice(), contractor: null, fileRecords: [] }));
    const application = await buildApplication({ incomingInvoice: { create, delete: remove } });

    const response = await upload(application, 'image/png');

    expect(response.statusCode).toBe(500);
    expect(remove).toHaveBeenCalledWith({ where: { id: 'incoming-1' } });
    expect(mocks.startOcrPipeline).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 415 for an unsupported file type', async () => {
    const create = vi.fn();
    const application = await buildApplication({ incomingInvoice: { create } });

    const response = await upload(application, 'text/plain');

    expect(response.statusCode).toBe(415);
    expect(response.json().message).toBe('Unsupported file type: text/plain. Allowed: PDF, JPEG, PNG, WebP, TIFF');
    expect(create).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 413 for a file over 20 MB', async () => {
    const create = vi.fn();
    const application = await buildApplication({ incomingInvoice: { create } });

    const response = await upload(application, 'application/pdf', Buffer.alloc(20 * 1024 * 1024 + 1));

    expect(response.statusCode).toBe(413);
    expect(create).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 400 when no file is sent', async () => {
    const application = await buildApplication({});

    const response = await send(application, '', {
      headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
      payload: '--boundary--\r\n',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe('No file uploaded');
    await application.close();
  });
});

describe('GET /companies/:companyId/incoming/:id/ocr-status', () => {
  const readStatus = async (findUnique: () => Promise<object | null>) => {
    const application = await buildApplication({ incomingInvoice: { findUnique } });
    const response = await application.inject({
      method: 'GET',
      url: `/companies/${companyAId}/incoming/incoming-1/ocr-status`,
      headers: { 'x-ksef-environment': 'TEST' },
      cookies: { auth_token: signAccessToken(application) },
    });
    await application.close();

    return response;
  };

  it('streams the terminal status and ends', async () => {
    const findUnique = vi.fn(async () => ({
      status: 'OCR_DONE', ocrError: null, ocrModel: 'model', ocrConfidence: 1, companyId: companyAId, environment: 'TEST',
    }));

    const response = await readStatus(findUnique);

    expect(response.headers['content-type']).toBe('text/event-stream');
    expect(response.body).toBe('data: {"status":"OCR_DONE","ocrError":null,"ocrModel":"model"}\n\n');
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'incoming-1' },
      select: { status: true, ocrError: true, ocrModel: true, ocrConfidence: true, companyId: true, environment: true },
    });
  });

  it('streams Not found for an invoice of the other environment', async () => {
    const response = await readStatus(async () => ({ status: 'OCR_DONE', companyId: companyAId, environment: 'PRODUCTION' }));

    expect(response.body).toBe('data: {"error":"Not found"}\n\n');
  });
});

describe('POST /companies/:companyId/incoming/:id/confirm', () => {
  it('returns 409 for an already confirmed invoice', async () => {
    const update = vi.fn();
    const application = await buildApplication({
      incomingInvoice: { findUnique: vi.fn(async () => storedIncomingInvoice({ status: 'CONFIRMED' })), update },
    });

    const response = await send(application, '/incoming-1/confirm', { payload: {} });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ statusCode: 409, error: 'Conflict', message: 'Cannot confirm invoice in status: CONFIRMED' });
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('links the contractor by the seller NIP', async () => {
    const findContractor = vi.fn(async () => ({ id: 'contractor-1' }));
    const update = vi.fn(async () => ({ ...storedIncomingInvoice({ status: 'CONFIRMED' }), contractor: null, fileRecords: [] }));
    const application = await buildApplication({
      incomingInvoice: { findUnique: vi.fn(async () => storedIncomingInvoice({ sellerNip: '5252248481' })), update },
      contractor: { findUnique: findContractor },
    });

    await send(application, '/incoming-1/confirm', { payload: {} });

    expect(findContractor).toHaveBeenCalledWith({ where: { companyId_nip: { companyId: companyAId, nip: '5252248481' } }, select: { id: true } });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: 'CONFIRMED', confirmedAt: expect.any(Date), contractorId: 'contractor-1' },
    }));
    await application.close();
  });
});

describe('POST /companies/:companyId/incoming/:id/reject', () => {
  it('returns 409 for a confirmed invoice', async () => {
    const update = vi.fn();
    const application = await buildApplication({
      incomingInvoice: { findUnique: vi.fn(async () => storedIncomingInvoice({ status: 'CONFIRMED' })), update },
    });

    const response = await send(application, '/incoming-1/reject');

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ statusCode: 409, error: 'Conflict', message: 'Cannot reject an already confirmed invoice' });
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });
});

describe('POST /companies/:companyId/incoming/ksef-sync', () => {
  beforeEach(() => {
    mocks.syncIncomingInvoicesFromKsef.mockReset();
  });

  it('syncs the requested range in the selected environment', async () => {
    mocks.syncIncomingInvoicesFromKsef.mockResolvedValue({ syncId: 'sync-1', created: 1, linked: 2, skipped: 3 });
    vi.stubEnv('ENCRYPTION_KEY', 'encryption-key');
    const application = await buildApplication({});

    const response = await send(application, '/ksef-sync', { payload: { dateFrom: '2026-01-01', dateTo: '2026-01-31' } });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ syncId: 'sync-1', created: 1, linked: 2, skipped: 3 });
    expect(mocks.syncIncomingInvoicesFromKsef).toHaveBeenCalledWith(
      expect.anything(), companyAId, 'encryption-key', 'TEST', '2026-01-01', '2026-01-31', expect.anything()
    );
    vi.unstubAllEnvs();
    await application.close();
  });

  it.each([
    ['2026-02-01', '2026-01-01', 'dateFrom must be before or equal to dateTo'],
    ['2024-01-01', '2026-01-01', 'Date range must not exceed 366 days'],
  ])('returns 400 for range %s - %s', async (dateFrom, dateTo, message) => {
    const application = await buildApplication({});

    const response = await send(application, '/ksef-sync', { payload: { dateFrom, dateTo } });

    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe(message);
    expect(mocks.syncIncomingInvoicesFromKsef).not.toHaveBeenCalled();
    await application.close();
  });
});
