'use client';

import { useMemo, useState, type Ref } from 'react';
import { Button } from '../../../../../components/atoms/Button';
import { EmptyState } from '../../../../../components/molecules/EmptyState';
import { MetricCard } from '../../../../../components/molecules/MetricCard';
import type { HouseholdCategory } from '../../../../../lib/api-types';
import { formatCount, formatDate, formatFileSize, formatMoney } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';
import { StatementCategoryPicker } from './StatementCategoryPicker';
import { StatementProblemBanner } from './StatementProblemBanner';
import { StatementReviewList } from './StatementReviewList';
import { StatementReviewTable } from './StatementReviewTable';
import {
  statementImportProblem,
  statementReviewTabRows,
  statementReviewTotals,
  type StatementImportState,
  type StatementProblemAction,
  type StatementReviewTab,
} from './statement-import-state';

const labels = t.household.ledger.statementImport;
const tabs: StatementReviewTab[] = ['all', 'new', 'alreadyInLedger', 'needCategory'];

interface StatementReviewProps {
  state: Extract<StatementImportState, { phase: 'review' | 'committing' }>;
  accountName: string;
  categories: HouseholdCategory[];
  headingRef: Ref<HTMLHeadingElement>;
  bannerRef: Ref<HTMLDivElement>;
  onToggle: (index: number) => void;
  onCategoryPicked: (index: number, categoryId: string | null) => void;
  onBack: () => void;
  onReplace: () => void;
  onCommit: () => void;
  onProblemAction: (action: StatementProblemAction) => void;
}

export function StatementReview({
  state,
  accountName,
  categories,
  headingRef,
  bannerRef,
  onToggle,
  onCategoryPicked,
  onBack,
  onReplace,
  onCommit,
  onProblemAction,
}: StatementReviewProps) {
  const [tab, setTab] = useState<StatementReviewTab>('all');
  const [pickerRowIndex, setPickerRowIndex] = useState<number | null>(null);
  const { preview, selection, categoryPicks } = state;
  const isCommitting = state.phase === 'committing';
  const totals = useMemo(() => statementReviewTotals(preview, selection, categoryPicks), [preview, selection, categoryPicks]);
  const tabRows = statementReviewTabRows(preview, tab, categoryPicks);
  const categoryNames = useMemo(() => new Map(categories.map((category) => [category.id, category.name])), [categories]);
  const problem = state.problem ? statementImportProblem(state.problem.code) : null;
  const pickerRow = pickerRowIndex === null ? null : preview.rows[pickerRowIndex];
  const pickerCategoryId = pickerRow ? (categoryPicks.has(pickerRow.index) ? categoryPicks.get(pickerRow.index) ?? null : pickerRow.suggestedCategoryId) : null;
  const notImported = preview.rows.filter((row) => row.status !== 'INVALID' && row.status !== 'ALREADY_IN_LEDGER' && !selection.has(row.index)).length;
  const payment = (count: number) => formatCount(count, labels.nouns.payment);
  const allAlreadyInLedger = totals.alreadyInLedger > 0 && totals.alreadyInLedger + totals.cannotImport === totals.rowsRead;
  const period = totals.periodStart && totals.periodEnd ? `${formatDate(totals.periodStart)} – ${formatDate(totals.periodEnd)}` : '';
  const reconciliation = preview.reconciliation;

  let footerText: string = labels.footer.willBeAdded(totals.willBeAdded, payment(totals.willBeAdded), accountName);
  if (isCommitting) footerText = labels.footer.saving(totals.willBeAdded, payment(totals.willBeAdded), accountName);
  else if (totals.willBeAdded === 0) footerText = labels.footer.nothingToImport;

  return (
    <fieldset disabled={isCommitting} className="min-w-0 space-y-5">
      <div className="space-y-1">
        <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight text-foreground outline-none">{labels.steps.review}</h2>
        <p className="break-words text-sm text-foreground-secondary">
          {labels.review.fileSummary(state.file.name, formatFileSize(state.file.size), accountName, period)}
          {state.columns && state.columns.suggestedFields.length > 0 ? ` · ${labels.review.matchedByName}` : ''}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label={labels.review.rowsRead}
          value={String(totals.rowsRead)}
          hint={totals.cannotImport > 0 ? labels.review.cannotImportMeta(totals.cannotImport) : undefined}
        />
        <MetricCard
          label={labels.review.willBeAdded}
          value={String(totals.willBeAdded)}
          hint={labels.review.moneyInOut(formatMoney(totals.moneyIn / 100), formatMoney(totals.moneyOut / 100))}
          accent="primary"
        />
        <MetricCard
          label={labels.review.alreadyInLedger}
          value={String(totals.alreadyInLedger)}
          hint={labels.review.alreadyInLedgerMeta}
        />
        <MetricCard
          label={labels.review.needCategory}
          value={String(totals.needCategory)}
          hint={totals.willBeAdded === 0 ? labels.review.nothingToPickMeta : labels.review.needCategoryMeta}
          accent={totals.needCategory > 0 ? 'warning' : 'default'}
        />
      </div>

      <p className="text-sm text-foreground-secondary">
        {reconciliation
          ? labels.review.balancesAgree(
              formatMoney(reconciliation.openingBalance),
              formatMoney(Math.round((Number(reconciliation.closingBalance) - Number(reconciliation.openingBalance)) * 100) / 100),
              formatMoney(reconciliation.closingBalance),
            )
          : labels.review.balanceNotAvailable}
      </p>

      {problem ? (
        <StatementProblemBanner
          tone={problem.tone}
          title={problem.title}
          body={problem.body}
          actions={problem.actions}
          bannerRef={bannerRef}
          onAction={onProblemAction}
        />
      ) : null}

      <div role="group" aria-label={labels.review.columns.status} className="flex flex-wrap gap-2">
        {tabs.map((tabName) => (
          <Button
            key={tabName}
            variant={tab === tabName ? 'primaryQuiet' : 'secondary'}
            size="sm"
            aria-pressed={tab === tabName}
            onClick={() => setTab(tabName)}
          >
            {labels.review.tabs[tabName]} ({totals.tabs[tabName]})
          </Button>
        ))}
      </div>

      {tabRows.length === 0 ? (
        <EmptyState
          title={allAlreadyInLedger ? labels.review.everythingInLedgerTitle : labels.review.noNewTitle}
          description={
            allAlreadyInLedger
              ? labels.review.everythingInLedgerBody(totals.alreadyInLedger, accountName)
              : labels.review.noNewBody(totals.rowsRead, accountName)
          }
          action={<Button variant="secondary" onClick={() => setTab('all')}>{labels.review.showAll(totals.rowsRead)}</Button>}
        />
      ) : (
        <>
          <StatementReviewTable
            rows={tabRows}
            selection={selection}
            categoryPicks={categoryPicks}
            categoryNames={categoryNames}
            disabled={isCommitting}
            onToggle={onToggle}
            onOpenPicker={setPickerRowIndex}
          />
          <StatementReviewList
            rows={tabRows}
            selection={selection}
            categoryPicks={categoryPicks}
            categoryNames={categoryNames}
            disabled={isCommitting}
            onToggle={onToggle}
            onOpenPicker={setPickerRowIndex}
          />
          <p className="text-xs text-muted">
            {labels.review.shownCount(tabRows.length, totals.rowsRead)} · {labels.review.categoriesSource}
          </p>
        </>
      )}

      <footer className="sticky bottom-0 -mx-1 flex flex-wrap items-center justify-between gap-3 border-t border-outline bg-surface-panel px-1 py-3">
        <div className="space-y-1 text-sm text-foreground-secondary">
          <p role={isCommitting ? 'status' : undefined}>{footerText}</p>
          {totals.cannotImport > 0 ? <p>{labels.footer.cannotImport(totals.cannotImport, formatCount(totals.cannotImport, labels.nouns.item))}</p> : null}
          {notImported > 0 ? <p>{labels.footer.unticked(notImported, payment(notImported))}</p> : null}
        </div>
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={onBack}>{labels.back}</Button>
          <Button variant="ghost" onClick={onReplace}>{labels.replaceFile}</Button>
          <Button onClick={onCommit} disabled={totals.willBeAdded === 0 || problem?.blocking === true} loading={isCommitting}>
            {isCommitting
              ? labels.importing(totals.willBeAdded, payment(totals.willBeAdded))
              : totals.willBeAdded === 0
                ? labels.importNothing
                : labels.importPayments(totals.willBeAdded, payment(totals.willBeAdded))}
          </Button>
        </div>
      </footer>

      <StatementCategoryPicker
        payee={pickerRow?.payee ?? null}
        categories={categories}
        currentCategoryId={pickerCategoryId}
        onPick={(categoryId) => {
          if (pickerRowIndex !== null) onCategoryPicked(pickerRowIndex, categoryId);
          setPickerRowIndex(null);
        }}
        onClose={() => setPickerRowIndex(null)}
      />
    </fieldset>
  );
}
