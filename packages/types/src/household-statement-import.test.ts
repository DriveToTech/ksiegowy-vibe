import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { statementImportReceiptSchema, statementPreviewHeadersSchema, type StatementImportReceipt } from './household-statement-import.js';

const legacyReceipt = () => Builder<StatementImportReceipt>().importBatchId('import-1').createdCount(2).accountBalance('10.00').build();

describe('statementImportReceiptSchema.safeParse()', () => {
  it('accepts the replay of a receipt confirmed before the redesign', () => {
    expect(statementImportReceiptSchema.safeParse(legacyReceipt())).toEqual({ success: true, data: legacyReceipt() });
  });
});

describe('statementPreviewHeadersSchema.safeParse()', () => {
  it('accepts a mapping that recognises only some columns', () => {
    const payload = { headers: ['Date', 'Note'], suggestedMapping: { date: 0 } };

    expect(statementPreviewHeadersSchema.safeParse(payload)).toEqual({ success: true, data: payload });
  });
});
