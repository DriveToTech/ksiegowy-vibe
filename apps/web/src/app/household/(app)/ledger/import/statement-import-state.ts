import {
  statementImportErrorCodes,
  type ConfirmStatementImportBody,
  type StatementColumnField,
  type StatementImportErrorCode,
  type StatementImportReceipt,
  type StatementPreview,
  type StatementPreviewHeaders,
  type StatementPreviewRow,
} from '../../../../../lib/api-types';
import { t } from '../../../../../lib/translations';

export const maximumStatementFileBytes = 5 * 1024 * 1024;

export type StatementProblemCode = StatementImportErrorCode | 'UNKNOWN';
export type StatementClientRejection = 'FILE_TOO_LARGE' | 'UNSUPPORTED_TYPE' | 'MULTIPLE_FILES';

export type ChooseProblem =
  | { kind: 'clientRejection'; reason: StatementClientRejection; fileName: string; fileSize: number }
  | { kind: 'previewFailure'; code: StatementProblemCode };

export type ReviewProblem = { kind: 'commitFailure'; code: StatementProblemCode };

export interface StatementColumns {
  separator: ',' | ';';
  headers: string[];
  mapping: Partial<Record<StatementColumnField, number>>;
  /** Columns that the server matched by header name, marked "Matched by column name". */
  suggestedFields: StatementColumnField[];
}

export type StatementImportState =
  | { phase: 'choose'; accountId: string; file: File | null; columns: StatementColumns | null; problem: ChooseProblem | null }
  | { phase: 'parsing'; accountId: string; file: File; columns: StatementColumns | null }
  | {
      phase: 'review' | 'committing';
      accountId: string;
      file: File;
      columns: StatementColumns | null;
      preview: StatementPreview;
      selection: ReadonlySet<number>;
      categoryPicks: ReadonlyMap<number, string | null>;
      problem: ReviewProblem | null;
    }
  | {
      phase: 'done';
      accountId: string;
      fileName: string;
      preview: StatementPreview;
      selection: ReadonlySet<number>;
      receipt: StatementImportReceipt;
    };

export type StatementImportAction =
  | { type: 'accountChosen'; accountId: string }
  | { type: 'fileChosen'; files: File[] }
  | { type: 'separatorChosen'; separator: ',' | ';' }
  | { type: 'columnChosen'; field: StatementColumnField; index: number | null }
  | { type: 'previewRequested' }
  | { type: 'columnsRequired'; separator: ',' | ';'; headers: StatementPreviewHeaders['headers']; suggestedMapping: StatementPreviewHeaders['suggestedMapping'] }
  | { type: 'previewReceived'; preview: StatementPreview }
  | { type: 'previewFailed'; code: StatementProblemCode }
  | { type: 'previewCancelled' }
  | { type: 'rowToggled'; index: number }
  | { type: 'categoryPicked'; index: number; categoryId: string | null }
  | { type: 'commitRequested' }
  | { type: 'commitSucceeded'; receipt: StatementImportReceipt }
  | { type: 'commitFailed'; code: StatementProblemCode }
  | { type: 'backRequested' }
  | { type: 'replaceRequested' };

export type StatementProblemAction =
  | 'replaceFile'
  | 'chooseAnotherFile'
  | 'useCsv'
  | 'tryAgain'
  | 'readAgain'
  | 'backToStepOne'
  | 'backToLedger';

interface StatementProblemRule {
  tone: 'error' | 'warning';
  actions: StatementProblemAction[];
  /** A blocking problem disables the import until the user reads the file again. */
  blocking?: true;
}

const portableDocumentFailure: StatementProblemRule = { tone: 'error', actions: ['useCsv', 'replaceFile'] };

const statementProblemRules = {
  INVALID_STATEMENT_REQUEST: { tone: 'error', actions: ['replaceFile'] },
  UNSUPPORTED_STATEMENT_TYPE: { tone: 'error', actions: ['chooseAnotherFile'] },
  INVALID_CSV: { tone: 'error', actions: ['replaceFile'] },
  INVALID_COLUMN_MAPPING: { tone: 'error', actions: [] },
  CURRENCY_MISMATCH: { tone: 'error', actions: ['replaceFile'] },
  STATEMENT_ROW_COUNT: { tone: 'error', actions: ['replaceFile'] },
  INVALID_PDF: portableDocumentFailure,
  PDF_ENCRYPTED: portableDocumentFailure,
  PDF_PAGE_LIMIT: portableDocumentFailure,
  PDF_NO_TEXT: portableDocumentFailure,
  PDF_UNSUPPORTED_LAYOUT: portableDocumentFailure,
  PDF_BALANCE_MISMATCH: portableDocumentFailure,
  PDF_PROCESSING_LIMIT: portableDocumentFailure,
  PDF_BUSY: { tone: 'warning', actions: ['tryAgain', 'replaceFile'] },
  PDF_UNAVAILABLE: { tone: 'warning', actions: ['useCsv', 'tryAgain'] },
  FST_REQ_FILE_TOO_LARGE: { tone: 'error', actions: ['chooseAnotherFile'] },
  ACCOUNT_NOT_FOUND: { tone: 'error', actions: ['backToLedger'] },
  STATEMENT_SESSION_LIMIT: { tone: 'warning', actions: ['tryAgain'] },
  RATE_LIMITED: { tone: 'warning', actions: ['tryAgain'] },
  IMPORT_EXPIRED: { tone: 'error', actions: ['readAgain'], blocking: true },
  NEW_DUPLICATES: { tone: 'error', actions: ['backToStepOne'], blocking: true },
  COMMITMENT_MATCH_STALE: { tone: 'error', actions: ['backToStepOne'], blocking: true },
  IMPORT_CONFLICT: { tone: 'error', actions: ['readAgain'], blocking: true },
  INVALID_SELECTION: { tone: 'error', actions: [] },
  CATEGORY_NOT_FOUND: { tone: 'warning', actions: [] },
} satisfies Record<StatementImportErrorCode, StatementProblemRule>;

/** Maps a server error code to its tone, copy and actions. An unknown code gives the generic error. */
export function statementImportProblem(code: string) {
  const knownCode = (statementImportErrorCodes as readonly string[]).includes(code) ? (code as StatementImportErrorCode) : null;
  if (!knownCode) {
    return {
      code: 'UNKNOWN' as const,
      tone: 'error' as const,
      title: t.household.ledger.statementImport.genericError,
      body: t.household.ledger.statementImport.nothingSaved,
      actions: ['tryAgain'] as StatementProblemAction[],
      blocking: false,
    };
  }
  const rule: StatementProblemRule = statementProblemRules[knownCode];
  return {
    code: knownCode,
    tone: rule.tone,
    ...t.household.ledger.statementImport.errors[knownCode],
    actions: rule.actions,
    blocking: rule.blocking === true,
  };
}

/** Browser pre-check only. The server stays authoritative for type and size. */
export function statementFileProblem(file: Pick<File, 'name' | 'size'>): 'UNSUPPORTED_TYPE' | 'FILE_TOO_LARGE' | null {
  const lowerCaseName = file.name.toLowerCase();
  if (!lowerCaseName.endsWith('.pdf') && !lowerCaseName.endsWith('.csv')) return 'UNSUPPORTED_TYPE';
  return file.size > maximumStatementFileBytes ? 'FILE_TOO_LARGE' : null;
}

/** Guess the CSV separator from the first line. It is only a default, the server validates it. */
export function detectStatementSeparator(text: string): ',' | ';' {
  const firstLine = text.split(/\r?\n/, 1)[0];
  const semicolons = firstLine.split(';').length - 1;
  const commas = firstLine.split(',').length - 1;
  return semicolons > commas ? ';' : ',';
}

/** Rows that are ticked when the preview arrives. Already imported rows and invalid rows stay unticked. */
export function defaultSelection(rows: StatementPreviewRow[]): ReadonlySet<number> {
  return new Set(rows.filter((row) => row.status !== 'INVALID' && row.status !== 'ALREADY_IN_LEDGER').map((row) => row.index));
}

function rowNeedsCategory(row: StatementPreviewRow, categoryPicks: ReadonlyMap<number, string | null>): boolean {
  const pick = categoryPicks.get(row.index);
  if (row.status === 'NEEDS_CATEGORY') return typeof pick !== 'string';
  if (row.status === 'RULE' || row.status === 'NEW') return pick === null;
  if (row.status === 'MATCHES_COMMITMENT') return row.matchedCategoryId === null && typeof pick !== 'string';
  return false;
}

export type StatementReviewTab = 'all' | 'new' | 'alreadyInLedger' | 'needCategory';

/** The rows that one review tab shows. */
export function statementReviewTabRows(
  preview: StatementPreview,
  tab: StatementReviewTab,
  categoryPicks: ReadonlyMap<number, string | null>,
): StatementPreviewRow[] {
  if (tab === 'all') return preview.rows;
  if (tab === 'alreadyInLedger') return preview.rows.filter((row) => row.status === 'ALREADY_IN_LEDGER');
  if (tab === 'needCategory') return preview.rows.filter((row) => rowNeedsCategory(row, categoryPicks));
  return preview.rows.filter((row) => row.status !== 'ALREADY_IN_LEDGER' && row.status !== 'INVALID');
}

/** Counters of the review, derived on every render and never stored. Money is in minor units. */
export function statementReviewTotals(
  preview: StatementPreview,
  selection: ReadonlySet<number>,
  categoryPicks: ReadonlyMap<number, string | null>,
) {
  const selectedRows = preview.rows.filter((row) => selection.has(row.index));
  const validDates = preview.rows.filter((row) => row.status !== 'INVALID').map((row) => row.date).sort();
  let moneyIn = 0;
  let moneyOut = 0;
  for (const row of selectedRows) {
    const minorUnits = Math.round(Number(row.amount) * 100);
    if (minorUnits >= 0) moneyIn += minorUnits;
    else moneyOut -= minorUnits;
  }

  return {
    rowsRead: preview.rows.length,
    cannotImport: preview.rows.filter((row) => row.status === 'INVALID').length,
    alreadyInLedger: preview.rows.filter((row) => row.status === 'ALREADY_IN_LEDGER').length,
    willBeAdded: selectedRows.length,
    needCategory: selectedRows.filter((row) => rowNeedsCategory(row, categoryPicks)).length,
    moneyIn,
    moneyOut,
    periodStart: validDates[0] ?? null,
    periodEnd: validDates[validDates.length - 1] ?? null,
    tabs: {
      all: preview.rows.length,
      new: statementReviewTabRows(preview, 'new', categoryPicks).length,
      alreadyInLedger: preview.rows.filter((row) => row.status === 'ALREADY_IN_LEDGER').length,
      needCategory: statementReviewTabRows(preview, 'needCategory', categoryPicks).length,
    },
  };
}

/**
 * The confirm body. A pick equal to the stored suggestion is left out, and a commitment row that already
 * has a category never sends an assignment.
 */
export function statementConfirmRequest(review: {
  preview: StatementPreview;
  selection: ReadonlySet<number>;
  categoryPicks: ReadonlyMap<number, string | null>;
}): ConfirmStatementImportBody {
  const selection = [...review.selection].sort((first, second) => first - second);
  const assignments: NonNullable<ConfirmStatementImportBody['assignments']> = [];
  for (const index of selection) {
    const row = review.preview.rows[index];
    if (!review.categoryPicks.has(index)) continue;
    if (row.status === 'MATCHES_COMMITMENT' && row.matchedCategoryId !== null) continue;
    const categoryId = review.categoryPicks.get(index) ?? null;
    if (categoryId !== row.suggestedCategoryId) assignments.push({ index, categoryId });
  }

  return assignments.length > 0
    ? { importId: review.preview.importId, selection, assignments }
    : { importId: review.preview.importId, selection };
}

export function initialStatementImportState(accountId: string): StatementImportState {
  return { phase: 'choose', accountId, file: null, columns: null, problem: null };
}

/** One pure reducer. Each action is accepted only in the phases of the spec, so a late response cannot move the flow back. */
export function statementImportReducer(state: StatementImportState, action: StatementImportAction): StatementImportState {
  if (state.phase === 'choose') {
    if (action.type === 'accountChosen') return { ...state, accountId: action.accountId, problem: null };
    if (action.type === 'fileChosen') {
      const [file] = action.files;
      if (action.files.length !== 1) {
        return { ...state, file: null, problem: { kind: 'clientRejection', reason: 'MULTIPLE_FILES', fileName: file?.name ?? '', fileSize: file?.size ?? 0 } };
      }
      const reason = statementFileProblem(file);
      if (reason) return { ...state, file: null, problem: { kind: 'clientRejection', reason, fileName: file.name, fileSize: file.size } };
      return { ...state, file, columns: null, problem: null };
    }
    if (action.type === 'separatorChosen') {
      return { ...state, columns: { separator: action.separator, headers: [], mapping: {}, suggestedFields: [] }, problem: null };
    }
    if (action.type === 'columnChosen' && state.columns) {
      const mapping = { ...state.columns.mapping };
      if (action.index === null) delete mapping[action.field];
      else mapping[action.field] = action.index;
      return { ...state, columns: { ...state.columns, mapping }, problem: null };
    }
    if (action.type === 'previewRequested' && state.file) {
      return { phase: 'parsing', accountId: state.accountId, file: state.file, columns: state.columns };
    }
    if (action.type === 'replaceRequested' && state.problem) return initialStatementImportState(state.accountId);
    return state;
  }

  if (state.phase === 'parsing') {
    if (action.type === 'columnsRequired') {
      const columns: StatementColumns = {
        separator: action.separator,
        headers: action.headers,
        mapping: action.suggestedMapping,
        suggestedFields: Object.keys(action.suggestedMapping) as StatementColumnField[],
      };
      return { phase: 'choose', accountId: state.accountId, file: state.file, columns, problem: null };
    }
    if (action.type === 'previewReceived') {
      return {
        phase: 'review',
        accountId: state.accountId,
        file: state.file,
        columns: state.columns,
        preview: action.preview,
        selection: defaultSelection(action.preview.rows),
        categoryPicks: new Map(),
        problem: null,
      };
    }
    if (action.type === 'previewFailed') {
      return { phase: 'choose', accountId: state.accountId, file: state.file, columns: state.columns, problem: { kind: 'previewFailure', code: action.code } };
    }
    if (action.type === 'previewCancelled') {
      return { phase: 'choose', accountId: state.accountId, file: state.file, columns: state.columns, problem: null };
    }
    return state;
  }

  if (state.phase === 'review') {
    if (action.type === 'rowToggled') {
      if (state.preview.rows[action.index]?.status === 'INVALID') return state;
      const selection = new Set(state.selection);
      if (!selection.delete(action.index)) selection.add(action.index);
      return { ...state, selection };
    }
    if (action.type === 'categoryPicked') {
      const categoryPicks = new Map(state.categoryPicks).set(action.index, action.categoryId);
      return { ...state, categoryPicks, problem: state.problem?.code === 'CATEGORY_NOT_FOUND' ? null : state.problem };
    }
    if (action.type === 'commitRequested') {
      const blocked = state.problem ? statementImportProblem(state.problem.code).blocking : false;
      const willBeAdded = statementReviewTotals(state.preview, state.selection, state.categoryPicks).willBeAdded;
      return blocked || willBeAdded === 0 ? state : { ...state, phase: 'committing' };
    }
    if (action.type === 'backRequested') {
      return { phase: 'choose', accountId: state.accountId, file: state.file, columns: state.columns, problem: null };
    }
    if (action.type === 'replaceRequested') return initialStatementImportState(state.accountId);
    return state;
  }

  if (state.phase === 'committing') {
    if (action.type === 'commitSucceeded') {
      return { phase: 'done', accountId: state.accountId, fileName: state.file.name, preview: state.preview, selection: state.selection, receipt: action.receipt };
    }
    if (action.type === 'commitFailed') {
      const categoryPicks = action.code === 'CATEGORY_NOT_FOUND' ? new Map<number, string | null>() : state.categoryPicks;
      return { ...state, phase: 'review', categoryPicks, problem: { kind: 'commitFailure', code: action.code } };
    }
  }

  return state;
}
