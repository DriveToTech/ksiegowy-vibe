import { describe, expect, it } from 'vitest';
import { InvoiceDomainError, type InvoiceDomainErrorCode } from './invoice-domain-error.js';

describe('InvoiceDomainError', () => {
  it.each<[InvoiceDomainErrorCode, number]>([
    ['COMPANY_NOT_FOUND', 404],
    ['INVOICE_NOT_FOUND', 404],
    ['INVOICE_NOT_DRAFT', 409],
    ['INVOICE_ISSUANCE_IN_PROGRESS', 409],
    ['INVOICE_ISSUANCE_STALE', 409],
    ['INVOICE_ISSUANCE_ARTIFACTS_MISSING', 409],
    ['CORRECTION_NUMBER_MUST_DIFFER', 409],
    ['KSEF_REFERENCE_NOT_ACCEPTED', 409],
    ['INVOICE_NOT_ACCEPTED_BY_KSEF', 409],
    ['INVOICE_NOT_ISSUED', 409],
    ['CONTRACTOR_EMAIL_MISSING', 409],
    ['INVOICE_PDF_NOT_FOUND', 409],
    ['INVOICE_PDF_FILE_MISSING', 500],
    ['EMAIL_DELIVERY_NOT_CONFIGURED', 501],
    ['EMAIL_DELIVERY_FAILED', 502],
    ['INVOICE_MISSING_LINES', 400],
    ['INVOICE_MISSING_CONTRACTOR', 400],
    ['INVOICE_BUYER_NIP_INVALID', 400],
    ['KOR_REFERENCE_MISSING', 400],
    ['CORRECTION_INPUT_INVALID', 400],
    ['KSEF_TOKEN_MISSING', 400],
    ['INVOICE_SNAPSHOT_INCOMPLETE', 500],
    ['INVOICE_XML_INVALID', 500],
    ['INVOICE_TOTALS_MISMATCH', 500],
    ['CONTRACTOR_NOT_FOUND', 404],
    ['DRAFT_NEGATIVE_UNIT_PRICE', 400],
    ['INVOICE_NOT_REVERTIBLE', 409],
    ['INVOICE_DOCUMENT_NOT_FOUND', 404],
    ['INVOICE_DOCUMENT_ACCESS_DENIED', 403],
    ['INVOICE_ALREADY_SUBMITTED_TO_KSEF', 409],
    ['KSEF_SUBMISSION_NOT_FOUND', 404],
    ['KSEF_SUBMISSION_FAILED', 502],
    ['KSEF_RECONCILIATION_FAILED', 502],
    ['KSEF_STATUS_POLL_FAILED', 502],
  ])('maps %s to HTTP %i and keeps message and cause', (code, statusCode) => {
    const cause = new Error('root cause');

    const error = new InvoiceDomainError(code, 'message', { cause });

    expect(error).toMatchObject({ code, statusCode, message: 'message', name: 'InvoiceDomainError', cause });
  });
});
