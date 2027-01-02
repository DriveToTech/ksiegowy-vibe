import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import {
  incomingInvoiceSummarySchema,
  uploadedIncomingInvoiceSchema,
  type IncomingInvoiceSummary,
} from './incoming-invoice.js';

const summary = () => Builder<IncomingInvoiceSummary>()
  .id('incoming-1').companyId('company-1').environment('TEST').contractorId(null).status('UPLOADED').sellerName(null)
  .sellerNip(null).invoiceNumber(null).issueDate(null).totalGross(null).currency(null).ocrError(null)
  .ksefEnvironment(null).createdAt('2026-05-01T08:00:00.000Z').updatedAt('2026-05-01T08:00:00.000Z').contractor(null)
  .build();

describe('incomingInvoiceSummarySchema.safeParse()', () => {
  it('accepts a list item without ksefReference, which the upload response must carry', () => {
    expect(incomingInvoiceSummarySchema.safeParse(summary())).toEqual({ success: true, data: summary() });
    expect(uploadedIncomingInvoiceSchema.safeParse(summary()).error?.issues.map((issue) => issue.path))
      .toEqual([['ksefReference']]);
  });
});
