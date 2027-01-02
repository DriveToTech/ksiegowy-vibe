'use client';

import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '../../../../../components/atoms/Button';
import { ClearanceStepper, type ClearanceStep } from '../../../../../components/molecules/ClearanceStepper';
import { ApiClientError, confirmHouseholdStatement, previewHouseholdStatement } from '../../../../../lib/api-client';
import type { HouseholdAccount, HouseholdCategory } from '@ksiegowy/types/household-ledger';
import type { StatementColumnField, StatementPreview } from '@ksiegowy/types/household-statement-import';
import { t } from '../../../../../lib/translations';
import { StatementAccountChoice } from './StatementAccountChoice';
import { StatementColumnMapping } from './StatementColumnMapping';
import { StatementDropZone } from './StatementDropZone';
import { StatementImportDone } from './StatementImportDone';
import { StatementImportFooter } from './StatementImportFooter';
import { StatementReview } from './StatementReview';
import {
  detectStatementSeparator,
  initialStatementImportState,
  statementConfirmRequest,
  statementImportProblem,
  statementImportReducer,
  type StatementColumns,
  type StatementProblemAction,
} from './statement-import-state';

const labels = t.household.ledger.statementImport;
const requiredFields: StatementColumnField[] = ['date', 'amount', 'payee'];
const columnFields: StatementColumnField[] = [...requiredFields, 'description', 'currency'];

interface StatementImportFlowProps {
  householdId: string;
  accounts: HouseholdAccount[];
  categories: HouseholdCategory[];
  /** The server-rendered formats and recent imports panels, shown on step 1 only. */
  aside: ReactNode;
}

/** The mapping is sent only when it covers the three required columns. */
function completeMapping(columns: StatementColumns | null): StatementColumns['mapping'] | undefined {
  return columns && requiredFields.every((field) => columns.mapping[field] !== undefined) ? columns.mapping : undefined;
}

export function StatementImportFlow({ householdId, accounts, categories, aside }: StatementImportFlowProps) {
  const router = useRouter();
  const [state, dispatch] = useReducer(statementImportReducer, accounts[0].id, initialStatementImportState);
  const abortControllerReference = useRef<AbortController | null>(null);
  const reviewHeadingReference = useRef<HTMLHeadingElement>(null);
  const doneHeadingReference = useRef<HTMLHeadingElement>(null);
  const bannerReference = useRef<HTMLDivElement>(null);
  const previewButtonReference = useRef<HTMLButtonElement>(null);
  const chosenFile = 'file' in state ? state.file : null;
  const accountName = accounts.find((account) => account.id === state.accountId)?.name ?? '';
  const reviewProblem = state.phase === 'review' ? state.problem : null;

  useEffect(() => () => abortControllerReference.current?.abort(), []);
  useEffect(() => {
    if (state.phase === 'review') reviewHeadingReference.current?.focus();
    // Saving disables every button, so focus moves to the heading instead of falling to the page.
    if (state.phase === 'committing') reviewHeadingReference.current?.focus({ preventScroll: true });
    if (state.phase === 'done') doneHeadingReference.current?.focus();
  }, [state.phase]);
  // Only a valid file reaches the state, and the effect runs only when the file changes.
  useEffect(() => {
    if (chosenFile) previewButtonReference.current?.focus();
  }, [chosenFile]);
  useEffect(() => {
    if (reviewProblem) bannerReference.current?.focus();
  }, [reviewProblem]);

  /** The only preview call site. A CSV gets its mapping from the server's suggestion when that covers the required columns. */
  const readStatement = async (file: File, accountId: string, columns: StatementColumns | null) => {
    abortControllerReference.current?.abort();
    const abortController = new AbortController();
    abortControllerReference.current = abortController;
    const isCsv = file.name.toLowerCase().endsWith('.csv');
    const separator = columns?.separator ?? (isCsv ? detectStatementSeparator(await file.slice(0, 4096).text()) : ',');

    const sendPreview = (mapping?: StatementColumns['mapping']) => {
      const formData = new FormData();
      formData.append('accountId', accountId);
      formData.append('file', file);
      if (isCsv) formData.append('separator', separator);
      for (const field of columnFields) {
        if (mapping?.[field] !== undefined) formData.append(field, String(mapping[field]));
      }
      return previewHouseholdStatement(householdId, formData, abortController.signal);
    };

    let result = await sendPreview(completeMapping(columns));
    let matchedColumns: StatementColumns | undefined;
    if ('headers' in result) {
      const { headers, suggestedMapping } = result;
      if (completeMapping({ separator, separatorDetected: true, headers, mapping: suggestedMapping, suggestedFields: [] }) === undefined) {
        dispatch({ type: 'columnsRequired', separator, headers, suggestedMapping });
        return;
      }
      matchedColumns = { separator, separatorDetected: columns?.separatorDetected ?? true, headers, mapping: suggestedMapping, suggestedFields: Object.keys(suggestedMapping) as StatementColumnField[] };
      result = await sendPreview(suggestedMapping);
      if ('headers' in result) {
        dispatch({ type: 'columnsRequired', separator, headers: result.headers, suggestedMapping: result.suggestedMapping });
        return;
      }
    }
    dispatch({ type: 'previewReceived', preview: result as StatementPreview, columns: matchedColumns });
  };

  const reportFailure = (action: 'previewFailed' | 'commitFailed') => (error: unknown) => {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    const code = statementImportProblem(error instanceof ApiClientError ? (error.code ?? '') : '').code;
    dispatch({ type: action, code });
    if (code === 'CATEGORY_NOT_FOUND') router.refresh();
  };

  const startReading = (file: File, columns: StatementColumns | null) => {
    dispatch({ type: 'previewRequested' });
    readStatement(file, state.accountId, columns).catch(reportFailure('previewFailed'));
  };

  const commitStatement = () => {
    if (state.phase !== 'review') return;
    dispatch({ type: 'commitRequested' });
    confirmHouseholdStatement(householdId, statementConfirmRequest(state))
      .then((receipt) => dispatch({ type: 'commitSucceeded', receipt }))
      .catch(reportFailure('commitFailed'));
  };

  const handleProblemAction = (action: StatementProblemAction) => {
    if (action === 'backToLedger') return router.push('/household/ledger');
    if (action === 'backToStepOne') return dispatch({ type: 'backRequested' });
    if (action === 'readAgain' && state.phase === 'review') {
      dispatch({ type: 'backRequested' });
      return startReading(state.file, state.columns);
    }
    if (action === 'tryAgain' && state.phase === 'choose' && state.file) startReading(state.file, state.columns);
    // A timed out confirm was rolled back, so the same request is safe to send again.
    if (action === 'tryAgain' && state.phase === 'review') commitStatement();
  };

  const stepStates: ClearanceStep['state'][] =
    state.phase === 'done' ? ['done', 'done', 'done'] : state.phase === 'review' || state.phase === 'committing' ? ['done', 'current', 'pending'] : ['current', 'pending', 'pending'];
  const steps: ClearanceStep[] = [labels.steps.chooseFile, labels.steps.review, labels.steps.done].map((label, position) => ({ label, state: stepStates[position] }));
  const currentStep = stepStates.indexOf('current') + 1 || 3;

  const isChoosing = state.phase === 'choose' || state.phase === 'parsing';
  const missingColumn = state.phase === 'choose' ? requiredFields.find((field) => state.columns && state.columns.mapping[field] === undefined) : undefined;
  let footerHint: string = labels.footer.locked;
  if (state.phase === 'choose') {
    footerHint = labels.footer.chooseFile;
    if (state.file) footerHint = labels.nothingSavedUntilConfirm;
    if (missingColumn) footerHint = labels.footer.chooseColumn(labels[missingColumn]);
    if (state.problem?.kind === 'clientRejection') footerHint = labels.footer.chooseValidFile;
    // The banner already says nothing was saved, so the footer names the way forward that the banner offers.
    if (state.problem?.kind === 'previewFailure') {
      const { actions } = statementImportProblem(state.problem.code);
      footerHint = actions.includes('useCsv') ? labels.footer.fixFile : actions.includes('tryAgain') ? labels.footer.tryAgain : labels.footer.replaceFile;
      if (state.problem.code === 'INVALID_COLUMN_MAPPING' && state.columns) footerHint = labels.footer.fixColumns;
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      <ClearanceStepper steps={steps} doneSuffix={labels.steps.doneSuffix} phoneProgress={labels.steps.phoneProgress(currentStep, steps[currentStep - 1].label)} />
      {isChoosing ? (
        // Source order is main column, aside, footer. The aside has no focusable elements, so the order changes nothing
        // for the keyboard. The footer comes last so it can pin to the bottom on phone.
        <div className="flex flex-1 flex-col gap-4.5 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[1fr_auto]">
          <div className="min-w-0 space-y-4.5 lg:col-start-1 lg:row-start-1">
            <StatementAccountChoice
              accounts={accounts}
              accountId={state.accountId}
              disabled={state.phase === 'parsing'}
              onChoose={(accountId) => dispatch({ type: 'accountChosen', accountId })}
            />
            <StatementDropZone
              file={state.file}
              accountName={accountName}
              isParsing={state.phase === 'parsing'}
              problem={state.phase === 'choose' ? state.problem : null}
              columnMapping={
                state.phase === 'choose' && state.columns ? (
                  <StatementColumnMapping
                    columns={state.columns}
                    disabled={false}
                    onSeparatorChosen={(separator) => {
                      const file = state.file;
                      if (!file) return;
                      dispatch({ type: 'separatorChosen', separator });
                      startReading(file, { separator, separatorDetected: false, headers: [], mapping: {}, suggestedFields: [] });
                    }}
                    onColumnChosen={(field, index) => dispatch({ type: 'columnChosen', field, index })}
                  />
                ) : undefined
              }
              onFilesChosen={(files) => dispatch({ type: 'fileChosen', files })}
              onReplaceRequested={() => dispatch({ type: 'replaceRequested' })}
              onCancelReading={() => {
                abortControllerReference.current?.abort();
                dispatch({ type: 'previewCancelled' });
              }}
              onProblemAction={handleProblemAction}
            />
          </div>
          <aside className="min-w-0 space-y-4.5 lg:col-start-2 lg:row-start-1 lg:self-start">{aside}</aside>
          <StatementImportFooter hint={footerHint}>
            <Button variant="ghost" href="/household/ledger">{t.household.transactionForm.cancel}</Button>
            <Button
              ref={previewButtonReference}
              disabled={state.phase !== 'choose' || !state.file || state.problem !== null || missingColumn !== undefined}
              loading={state.phase === 'parsing'}
              onClick={() => state.file && startReading(state.file, state.columns)}
            >
              {state.phase === 'parsing' ? labels.parsing.button : labels.preview}
            </Button>
          </StatementImportFooter>
        </div>
      ) : null}
      {state.phase === 'review' || state.phase === 'committing' ? (
        <StatementReview
          state={state}
          accountName={accountName}
          categories={categories}
          headingRef={reviewHeadingReference}
          bannerRef={bannerReference}
          onToggle={(index) => dispatch({ type: 'rowToggled', index })}
          onCategoryPicked={(index, categoryId) => dispatch({ type: 'categoryPicked', index, categoryId })}
          onBack={() => dispatch({ type: 'backRequested' })}
          onReplace={() => dispatch({ type: 'replaceRequested' })}
          onCommit={commitStatement}
          onProblemAction={handleProblemAction}
        />
      ) : null}
      {state.phase === 'done' ? <StatementImportDone state={state} accountName={accountName} headingRef={doneHeadingReference} /> : null}
    </div>
  );
}
