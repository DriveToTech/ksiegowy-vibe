import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestOutgoingInvoiceRoute, storedInvoice } from './outgoing-route-fixtures.js';

const serviceCalls = vi.hoisted(() => ({
  submitInvoiceToKsef: vi.fn(),
  attachKsefSubmissionReferences: vi.fn(),
  pollKsefSubmissionStatus: vi.fn(),
}));

vi.mock('../../services/invoice-ksef-submission.service.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  submitInvoiceToKsef: serviceCalls.submitInvoiceToKsef,
}));

vi.mock('../../services/ksef-submission-status.service.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  attachKsefSubmissionReferences: serviceCalls.attachKsefSubmissionReferences,
  pollKsefSubmissionStatus: serviceCalls.pollKsefSubmissionStatus,
}));

const submitted = { referenceNumber: 'reference-1', submissionId: 'submission-1' };
const accepted = { status: 'accepted', ksefReferenceNumber: 'KSEF-1' };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe('POST /companies/:companyId/invoices/:id/submit-ksef', () => {
  it('returns the submission', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64));
    serviceCalls.submitInvoiceToKsef.mockResolvedValue(submitted);

    const response = await requestOutgoingInvoiceRoute(
      { invoice: { findUnique: vi.fn().mockResolvedValue(storedInvoice) } },
      { method: 'POST', path: '/invoice-1/submit-ksef' },
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(submitted);
    expect(serviceCalls.submitInvoiceToKsef).toHaveBeenCalledWith(expect.anything(), 'invoice-1', 'company-1', 'a'.repeat(64), 'TEST');
  });

  it.each([
    [{ status: 'DRAFT' }, 'Invoice must be ISSUED before submitting to KSeF (current status: DRAFT)'],
    [{ ksefStates: [{ status: 'ACCEPTED', ksefReference: 'KSEF-1' }] }, 'Invoice was already submitted to KSeF (current KSeF status: ACCEPTED)'],
    [{ invoiceNumber: null }, 'Invoice has no invoice number assigned'],
  ])('answers 409 for %j', async (override, message) => {
    vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64));

    const response = await requestOutgoingInvoiceRoute(
      { invoice: { findUnique: vi.fn().mockResolvedValue({ ...storedInvoice, ...override }) } },
      { method: 'POST', path: '/invoice-1/submit-ksef' },
    );

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ statusCode: 409, error: 'Conflict', message });
    expect(serviceCalls.submitInvoiceToKsef).not.toHaveBeenCalled();
  });

  it('answers 500 without an encryption key', async () => {
    vi.stubEnv('ENCRYPTION_KEY', '');

    const response = await requestOutgoingInvoiceRoute({}, { method: 'POST', path: '/invoice-1/submit-ksef' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ statusCode: 500, error: 'Internal Server Error', message: 'ENCRYPTION_KEY is not configured' });
  });
});

describe('POST /companies/:companyId/invoices/:id/ksef-reconcile', () => {
  it('attaches the references and returns the polled status', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64));
    serviceCalls.attachKsefSubmissionReferences.mockResolvedValue('submission-1');
    serviceCalls.pollKsefSubmissionStatus.mockResolvedValue(accepted);

    const response = await requestOutgoingInvoiceRoute({}, {
      method: 'POST', path: '/invoice-1/ksef-reconcile', payload: { sessionReferenceNumber: 'session-1', referenceNumber: 'reference-1' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(accepted);
    expect(serviceCalls.attachKsefSubmissionReferences).toHaveBeenCalledWith(expect.anything(), 'invoice-1', 'company-1', 'TEST', 'session-1', 'reference-1');
    expect(serviceCalls.pollKsefSubmissionStatus).toHaveBeenCalledWith(expect.anything(), 'submission-1', 'company-1', 'a'.repeat(64));
  });

  it('answers 400 for blank references', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64));

    const response = await requestOutgoingInvoiceRoute({}, {
      method: 'POST', path: '/invoice-1/ksef-reconcile', payload: { sessionReferenceNumber: ' ', referenceNumber: 'reference-1' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ statusCode: 400, error: 'Bad Request', message: 'Both KSeF sessionReferenceNumber and referenceNumber are required' });
  });
});

describe('GET /companies/:companyId/invoices/:id/ksef-status', () => {
  it('polls the latest submission', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64));
    serviceCalls.pollKsefSubmissionStatus.mockResolvedValue(accepted);
    const findFirst = vi.fn().mockResolvedValue({ id: 'submission-1' });

    const response = await requestOutgoingInvoiceRoute({ ksefSubmission: { findFirst } }, { method: 'GET', path: '/invoice-1/ksef-status' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(accepted);
    expect(findFirst).toHaveBeenCalledWith({
      where: { invoiceId: 'invoice-1', companyId: 'company-1', environment: 'TEST' },
      orderBy: { attemptNumber: 'desc' },
    });
  });

  it('answers 404 without a submission', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64));

    const response = await requestOutgoingInvoiceRoute(
      { ksefSubmission: { findFirst: vi.fn().mockResolvedValue(null) } },
      { method: 'GET', path: '/invoice-1/ksef-status' },
    );

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'No KSeF submission found for this invoice' });
  });
});
