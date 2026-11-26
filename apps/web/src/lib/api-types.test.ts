import { describe, expectTypeOf, it } from 'vitest';
import type { StatementImportStatus, StatementPreviewRow } from './api-types';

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
