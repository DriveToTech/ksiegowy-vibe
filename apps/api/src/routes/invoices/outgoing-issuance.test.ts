import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoiceBody, requestOutgoingInvoiceRoute, storedInvoice } from './outgoing-route-fixtures.js';

const serviceCalls = vi.hoisted(() => ({
  issueInvoice: vi.fn(),
  finalizeInvoiceIssuance: vi.fn(),
  saveFile: vi.fn(),
  readFile: vi.fn(),
  triggerBackup: vi.fn(),
  sendInvoiceEmail: vi.fn(),
}));

vi.mock('../../services/invoice-issuance-transaction.service.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  issueInvoice: serviceCalls.issueInvoice,
  finalizeInvoiceIssuance: serviceCalls.finalizeInvoiceIssuance,
}));
vi.mock('../../services/storage/local-fs.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  saveFile: serviceCalls.saveFile,
  readFile: serviceCalls.readFile,
}));
vi.mock('../../services/backup/company-backup-policy.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  triggerCompanyBackupAfterInvoiceIssued: serviceCalls.triggerBackup,
}));
vi.mock('../../services/invoice-email.service.js', () => ({
  InvoiceEmailService: class {
    public readonly sendInvoiceEmail = serviceCalls.sendInvoiceEmail;
  },
}));

const missingArtifactsBody = {
  statusCode: 409,
  error: 'Conflict',
  message: 'Issued invoice artifacts are missing; manual artifact recovery is required',
};
const storedFiles = [{ id: 'pdf-1', type: 'outgoing_pdf' }, { id: 'xml-1', type: 'outgoing_xml' }];

afterEach(() => vi.resetAllMocks());

describe('POST /companies/:companyId/invoices/:id/issue', () => {
  it('persists PDF then XML, finalizes, triggers the backup and returns the invoice', async () => {
    serviceCalls.issueInvoice.mockResolvedValue({
      invoice: { issueDate: storedInvoice.issueDate, invoiceNumber: 'FV/1/2026' },
      pdfBuffer: Buffer.from('pdf'),
      xmlString: '<xml/>',
      pdfChecksum: 'pdf-checksum',
      xmlChecksum: 'xml-checksum',
    });

    const response = await requestOutgoingInvoiceRoute(
      { invoice: { findUnique: vi.fn().mockResolvedValueOnce({ ...storedInvoice, status: 'DRAFT' }).mockResolvedValue(storedInvoice) } },
      { method: 'POST', path: '/invoice-1/issue' },
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(invoiceBody);
    const savedFile = { companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST', storageBase: './storage', date: storedInvoice.issueDate };
    expect(serviceCalls.saveFile.mock.calls.map((call) => call[1])).toEqual([
      { ...savedFile, type: 'outgoing_pdf', ext: 'pdf', mimeType: 'application/pdf', data: Buffer.from('pdf') },
      { ...savedFile, type: 'outgoing_xml', ext: 'xml', mimeType: 'application/xml', data: Buffer.from('<xml/>') },
    ]);
    expect(serviceCalls.finalizeInvoiceIssuance).toHaveBeenCalledWith(expect.anything(), 'invoice-1', 'company-1', 'TEST', 'pdf-checksum', 'xml-checksum');
    expect(serviceCalls.triggerBackup).toHaveBeenCalledWith(expect.anything(), expect.anything(), './storage', 'company-1', 'invoice-1');
  });

  it('returns the stored invoice when it is already issued', async () => {
    serviceCalls.readFile.mockResolvedValue({ data: Buffer.from('file') });

    const response = await requestOutgoingInvoiceRoute({
      invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice) },
      fileRecord: { findMany: vi.fn().mockResolvedValue(storedFiles) },
    }, { method: 'POST', path: '/invoice-1/issue' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(invoiceBody);
    expect(serviceCalls.issueInvoice).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing XML record', [storedFiles[0]]],
    ['an unreadable file', storedFiles],
  ])('answers 409 for an issued invoice with %s', async (_label, files) => {
    serviceCalls.readFile.mockRejectedValue(new Error('ENOENT'));

    const response = await requestOutgoingInvoiceRoute({
      invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice) },
      fileRecord: { findMany: vi.fn().mockResolvedValue(files) },
    }, { method: 'POST', path: '/invoice-1/issue' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual(missingArtifactsBody);
  });
});

describe.each([
  ['pdf', 'PDF', 'application/pdf'],
  ['xml', 'XML', 'application/xml'],
])('GET /companies/:companyId/invoices/:id/%s', (extension, label, mimeType) => {
  it('streams the stored file', async () => {
    serviceCalls.readFile.mockResolvedValue({ data: Buffer.from('content') });

    const response = await requestOutgoingInvoiceRoute({
      invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice) },
      fileRecord: { findFirst: vi.fn().mockResolvedValue({ id: 'file-1' }) },
    }, { method: 'GET', path: `/invoice-1/${extension}` });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(mimeType);
    expect(response.headers['content-disposition']).toBe(`attachment; filename="faktura-FV-1-2026.${extension}"`);
    expect(response.headers['content-length']).toBe('7');
    expect(response.body).toBe('content');
  });

  it('answers 404 without a file record', async () => {
    const response = await requestOutgoingInvoiceRoute({
      invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice) },
      fileRecord: { findFirst: vi.fn().mockResolvedValue(null) },
    }, { method: 'GET', path: `/invoice-1/${extension}` });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: `${label} not found for this invoice` });
  });

  it.each([
    [404, 'Not Found', `${label} file missing from storage`],
    [403, 'Forbidden', 'Access denied'],
  ])('maps a storage failure %i', async (statusCode, error, message) => {
    serviceCalls.readFile.mockRejectedValue(Object.assign(new Error('storage'), { statusCode }));

    const response = await requestOutgoingInvoiceRoute({
      invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice) },
      fileRecord: { findFirst: vi.fn().mockResolvedValue({ id: 'file-1' }) },
    }, { method: 'GET', path: `/invoice-1/${extension}` });

    expect(response.statusCode).toBe(statusCode);
    expect(response.json()).toEqual({ statusCode, error, message });
  });
});

describe('POST /companies/:companyId/invoices/:id/send-email', () => {
  it('returns the e-mail id', async () => {
    serviceCalls.sendInvoiceEmail.mockResolvedValue({ emailId: 'email-1' });

    const response = await requestOutgoingInvoiceRoute({}, { method: 'POST', path: '/invoice-1/send-email' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ emailId: 'email-1' });
    expect(serviceCalls.sendInvoiceEmail).toHaveBeenCalledWith({ companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST' });
  });
});
