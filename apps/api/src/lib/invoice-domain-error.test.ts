import { describe, expect, it } from 'vitest';
import { InvoiceDomainError, invoiceDomainErrorStatusByCode, type InvoiceDomainErrorCode } from './invoice-domain-error.js';

describe('InvoiceDomainError', () => {
  it.each(Object.entries(invoiceDomainErrorStatusByCode) as Array<[InvoiceDomainErrorCode, number]>)(
    'maps %s to HTTP %i and keeps message and cause',
    (code, statusCode) => {
      const cause = new Error('root cause');

      const error = new InvoiceDomainError(code, 'message', { cause });

      expect(error).toMatchObject({ code, statusCode, message: 'message', name: 'InvoiceDomainError', cause });
    },
  );

  it('keeps totals mismatch and invalid XML at 500 by decision', () => {
    expect(invoiceDomainErrorStatusByCode.INVOICE_TOTALS_MISMATCH).toBe(500);
    expect(invoiceDomainErrorStatusByCode.INVOICE_XML_INVALID).toBe(500);
  });
});
