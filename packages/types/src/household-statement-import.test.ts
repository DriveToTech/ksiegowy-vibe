import { describe, expect, expectTypeOf, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { statementImportReceiptSchema, statementPreviewHeadersSchema, type StatementImportReceipt, type StatementImportStatus, type StatementPreviewRow } from './household-statement-import.js';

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

describe('StatementImportStatus', () => {
  it('equals the six statuses of the statement import contract', () => {
    expectTypeOf<StatementImportStatus>().toEqualTypeOf<
      'INVALID' | 'ALREADY_IN_LEDGER' | 'MATCHES_COMMITMENT' | 'RULE' | 'NEW' | 'NEEDS_CATEGORY'
    >();
  });

  it('exposes the matched category and no deprecated issue on a preview row', () => {
    expectTypeOf<StatementPreviewRow['matchedCategoryId']>().toEqualTypeOf<string | null>();
    expectTypeOf<StatementPreviewRow>().not.toHaveProperty('issue');
  });
});
