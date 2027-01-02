import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { invoiceSummarySchema, type InvoiceSummary } from './outgoing-invoice.js';

const summary = () => Builder<InvoiceSummary>()
  .id('invoice-1').companyId('company-1').environment('TEST').contractorId(null).invoiceNumber(null)
  .status('ISSUING').invoiceType('VAT').issueDate('2026-05-01').totalNet('100').totalVat('23').totalGross('123')
  .currency('PLN').ksefStatus('not_submitted').issuedAt(null)
  .createdAt('2026-05-01T08:00:00.000Z').updatedAt('2026-05-01T08:00:00.000Z').contractor(null)
  .build();

describe('invoiceSummarySchema.safeParse()', () => {
  it('accepts a draft being issued and rejects a database KSeF status', () => {
    expect(invoiceSummarySchema.safeParse(summary())).toEqual({ success: true, data: summary() });
    expect(invoiceSummarySchema.safeParse({ ...summary(), ksefStatus: 'OFFLINE_QUEUED' }).success).toBe(false);
  });
});
