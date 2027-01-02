import { Builder } from 'builder-pattern';
import { describe, expect, it } from 'vitest';
import {
  detectStatementSeparator,
  statementConfirmRequest,
  statementFileProblem,
  statementImportProblem,
  statementImportReducer,
  statementReviewTotals,
  type StatementImportState,
} from './statement-import-state';
import {
  statementImportErrorCodes,
  type StatementImportStatus,
  type StatementPreview,
  type StatementPreviewRow,
} from '@ksiegowy/types/household-statement-import';

const statementRowBuilder = (index: number, status: StatementImportStatus, overrides: Partial<StatementPreviewRow> = {}) =>
  Builder<StatementPreviewRow>({
    index,
    date: `2026-11-${String(index + 1).padStart(2, '0')}`,
    amount: '-10.00',
    payee: `Payee ${index}`,
    bankDescription: null,
    status,
    suggestedCategoryId: null,
    matchedCommitmentName: null,
    matchedCategoryId: null,
    ...overrides,
  }).build();

const sixStatusPreview = (): StatementPreview => ({
  importId: 'import-1',
  currency: 'PLN',
  accountBalance: '100.00',
  reconciliation: null,
  rows: [
    statementRowBuilder(0, 'INVALID'),
    statementRowBuilder(1, 'ALREADY_IN_LEDGER'),
    statementRowBuilder(2, 'MATCHES_COMMITMENT', { matchedCommitmentName: 'Netflix', matchedCategoryId: 'cat-subscriptions' }),
    statementRowBuilder(3, 'RULE', { suggestedCategoryId: 'cat-food', amount: '25.00' }),
    statementRowBuilder(4, 'NEW', { suggestedCategoryId: 'cat-fuel' }),
    statementRowBuilder(5, 'NEEDS_CATEGORY'),
  ],
});

const parsingState = (): StatementImportState => ({
  phase: 'parsing',
  accountId: 'account-1',
  file: new File(['a'], 'statement.csv'),
  columns: null,
});

const reviewState = (): Extract<StatementImportState, { phase: 'review' | 'committing' }> => ({
  phase: 'review',
  accountId: 'account-1',
  file: new File(['a'], 'statement.csv'),
  columns: null,
  preview: sixStatusPreview(),
  selection: new Set([2, 3, 4, 5]),
  categoryPicks: new Map([[5, 'cat-other']]),
  problem: null,
});

describe('statementImportReducer()', () => {
  it('ticks the default rows when the preview arrives', () => {
    const state = statementImportReducer(parsingState(), { type: 'previewReceived', preview: sixStatusPreview() });

    expect(state).toMatchObject({ phase: 'review', selection: new Set([2, 3, 4, 5]), categoryPicks: new Map() });
  });

  it('keeps the columns matched by name when the preview arrives', () => {
    const columns = { separator: ';' as const, separatorDetected: true, headers: ['Data'], mapping: { date: 0 }, suggestedFields: ['date' as const] };
    const state = statementImportReducer(parsingState(), { type: 'previewReceived', preview: sixStatusPreview(), columns });

    expect(state).toMatchObject({ phase: 'review', columns });
  });

  it('marks the separator as detected when the server asks for the columns, and as chosen after the user picks one', () => {
    const columnsState = statementImportReducer(parsingState(), {
      type: 'columnsRequired',
      separator: ';',
      headers: ['Data', 'Kwota'],
      suggestedMapping: { date: 0 },
    });

    expect(columnsState).toMatchObject({ phase: 'choose', columns: { separator: ';', separatorDetected: true, suggestedFields: ['date'] } });
    expect(statementImportReducer(columnsState, { type: 'separatorChosen', separator: ',' })).toMatchObject({
      phase: 'choose',
      columns: { separator: ',', separatorDetected: false, headers: [], mapping: {}, suggestedFields: [] },
    });
  });

  it('ignores a late preview in the choose phase', () => {
    const chooseState: StatementImportState = { phase: 'choose', accountId: 'account-1', file: null, columns: null, problem: null };

    expect(statementImportReducer(chooseState, { type: 'previewReceived', preview: sixStatusPreview() })).toBe(chooseState);
  });

  it('keeps the file when the preview fails', () => {
    const state = statementImportReducer(parsingState(), { type: 'previewFailed', code: 'PDF_NO_TEXT' });

    expect(state).toMatchObject({ phase: 'choose', problem: { kind: 'previewFailure', code: 'PDF_NO_TEXT' } });
    expect(state.phase === 'choose' && state.file?.name).toBe('statement.csv');
  });

  it('leaves an invalid row unticked when it is toggled', () => {
    const state = reviewState();

    expect(statementImportReducer(state, { type: 'rowToggled', index: 0 })).toBe(state);
    expect(statementImportReducer(state, { type: 'rowToggled', index: 3 })).toMatchObject({ selection: new Set([2, 4, 5]) });
  });

  it('keeps the account when going back or replacing the file', () => {
    expect(statementImportReducer(reviewState(), { type: 'backRequested' })).toMatchObject({ phase: 'choose', accountId: 'account-1' });
    expect(statementImportReducer(reviewState(), { type: 'replaceRequested' })).toEqual({
      phase: 'choose',
      accountId: 'account-1',
      file: null,
      columns: null,
      problem: null,
    });
  });

  it('empties the category picks when a category no longer exists', () => {
    const committing = { ...reviewState(), phase: 'committing' as const };

    expect(statementImportReducer(committing, { type: 'commitFailed', code: 'CATEGORY_NOT_FOUND' })).toMatchObject({
      phase: 'review',
      categoryPicks: new Map(),
      problem: { kind: 'commitFailure', code: 'CATEGORY_NOT_FOUND' },
    });
  });

  it('refuses to commit while a blocking problem is shown', () => {
    const blocked = { ...reviewState(), problem: { kind: 'commitFailure' as const, code: 'NEW_DUPLICATES' as const } };

    expect(statementImportReducer(blocked, { type: 'commitRequested' })).toBe(blocked);
    expect(statementImportReducer(reviewState(), { type: 'commitRequested' })).toMatchObject({ phase: 'committing' });
  });
});

describe('statementReviewTotals()', () => {
  it('derives the counters from the six statuses and the picks', () => {
    const preview = sixStatusPreview();
    preview.rows.push(statementRowBuilder(6, 'MATCHES_COMMITMENT', { matchedCommitmentName: 'Gym' }));

    expect(
      statementReviewTotals(preview, new Set([2, 3, 4, 5, 6]), new Map<number, string | null>([[3, null], [5, 'cat-other']])),
    ).toEqual({
      rowsRead: 7,
      cannotImport: 1,
      alreadyInLedger: 1,
      willBeAdded: 5,
      needCategory: 2,
      moneyIn: 2500,
      moneyOut: 4000,
      periodStart: '2026-11-02',
      periodEnd: '2026-11-07',
      tabs: { all: 7, new: 5, alreadyInLedger: 1, needCategory: 2 },
    });
  });
});

describe('statementConfirmRequest()', () => {
  it('sends only picks that differ from the suggestion and skips pinned commitment categories', () => {
    const preview = sixStatusPreview();
    preview.rows.push(statementRowBuilder(6, 'MATCHES_COMMITMENT', { matchedCommitmentName: 'Gym' }));
    const categoryPicks = new Map<number, string | null>([
      [2, 'cat-ignored'],
      [3, null],
      [4, 'cat-fuel'],
      [5, 'cat-other'],
      [6, 'cat-gym'],
    ]);

    expect(statementConfirmRequest({ preview, selection: new Set([6, 5, 4, 3, 2]), categoryPicks })).toEqual({
      importId: 'import-1',
      selection: [2, 3, 4, 5, 6],
      assignments: [
        { index: 3, categoryId: null },
        { index: 5, categoryId: 'cat-other' },
        { index: 6, categoryId: 'cat-gym' },
      ],
    });
  });

  it('leaves out assignments when there are none', () => {
    expect(statementConfirmRequest({ preview: sixStatusPreview(), selection: new Set([3]), categoryPicks: new Map() })).toEqual({
      importId: 'import-1',
      selection: [3],
    });
  });
});

describe('statementFileProblem()', () => {
  it('accepts upper case extensions and rejects other types and oversized files', () => {
    expect(statementFileProblem({ name: 'STATEMENT.PDF', size: 10 })).toBeNull();
    expect(statementFileProblem({ name: 'statement.xlsx', size: 10 })).toBe('UNSUPPORTED_TYPE');
    expect(statementFileProblem({ name: 'statement.csv', size: 5 * 1024 * 1024 })).toBeNull();
    expect(statementFileProblem({ name: 'statement.csv', size: 5 * 1024 * 1024 + 1 })).toBe('FILE_TOO_LARGE');
  });
});

describe('detectStatementSeparator()', () => {
  it('picks the separator that is used more in the header line', () => {
    expect(detectStatementSeparator('Data;Kwota;Kontrahent\n2026-11-01;1,50;Shop')).toBe(';');
    expect(detectStatementSeparator('Date,Amount,Payee\n2026-11-01,1.50,Shop')).toBe(',');
  });
});

describe('statementImportProblem()', () => {
  it('describes every error code with a tone, a title and a body', () => {
    for (const code of statementImportErrorCodes) {
      const problem = statementImportProblem(code);
      expect(problem.title).not.toBe('');
      expect(problem.body).not.toBe('');
      expect(['error', 'warning']).toContain(problem.tone);
    }
  });

  it('offers try again and replace file when the service is busy', () => {
    expect(statementImportProblem('PDF_BUSY')).toMatchObject({ tone: 'warning', actions: ['tryAgain', 'replaceFile'], blocking: false });
  });

  it('offers a non-blocking retry when the confirm timed out and was rolled back', () => {
    expect(statementImportProblem('IMPORT_TIMEOUT')).toMatchObject({ code: 'IMPORT_TIMEOUT', tone: 'warning', actions: ['tryAgain'], blocking: false });
  });

  it('warns about new duplicates and keeps the import blocked', () => {
    expect(statementImportProblem('NEW_DUPLICATES')).toMatchObject({ tone: 'warning', actions: ['backToStepOne'], blocking: true });
  });

  it('maps an unknown code to the generic error', () => {
    expect(statementImportProblem('SOMETHING_ELSE')).toMatchObject({ code: 'UNKNOWN', tone: 'error' });
  });
});
