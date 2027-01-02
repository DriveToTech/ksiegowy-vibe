import { statementImportErrorCodes, type StatementImportErrorCode } from '@ksiegowy/types/household-statement-import';
import { t } from '../../../../../lib/translations';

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
  NEW_DUPLICATES: { tone: 'warning', actions: ['backToStepOne'], blocking: true },
  COMMITMENT_MATCH_STALE: { tone: 'error', actions: ['backToStepOne'], blocking: true },
  IMPORT_CONFLICT: { tone: 'error', actions: ['readAgain'], blocking: true },
  // The server rolled the confirm back, so sending the same request again is safe.
  IMPORT_TIMEOUT: { tone: 'warning', actions: ['tryAgain'] },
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
