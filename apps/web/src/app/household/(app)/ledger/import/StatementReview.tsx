'use client';

import { useMemo, useState, type Ref } from 'react';
import { Button } from '../../../../../components/atoms/Button';
import { AppIcon } from '../../../../../components/icons/AppIcon';
import { Banner } from '../../../../../components/molecules/Banner';
import { EmptyState } from '../../../../../components/molecules/EmptyState';
import { MetricCard } from '../../../../../components/molecules/MetricCard';
import { SegmentedControl } from '../../../../../components/molecules/SegmentedControl';
import type { HouseholdCategory } from '@ksiegowy/types/household-ledger';
import { formatCount, formatDate, formatFileSize, formatMoney } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';
import { StatementCategoryPicker } from './StatementCategoryPicker';
import { StatementFileCard } from './StatementFileCard';
import { StatementImportFooter } from './StatementImportFooter';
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

  let footerText: string = formatCount(totals.willBeAdded, labels.footer.willBeAdded)(totals.willBeAdded, accountName);
  if (isCommitting) footerText = labels.footer.saving(totals.willBeAdded, payment(totals.willBeAdded), accountName);
  else if (problem?.blocking) footerText = labels.nothingSaved;
  else if (totals.willBeAdded === 0) footerText = labels.footer.nothingToImport;

  return (
    <div className="flex flex-1 flex-col gap-5">
      {/* Chromium does not flex a fieldset's content, so the fieldset is `contents` and only disables. */}
      <fieldset disabled={isCommitting} className="contents">
        <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight text-foreground outline-none">{labels.steps.review}</h2>

        {/* A refused save sits on top, so it is the first thing read after focus moves to it. */}
        {problem ? (
          <StatementProblemBanner
            code={problem.code}
            tone={problem.tone}
            title={problem.title}
            body={problem.body}
            actions={problem.actions}
            bannerRef={bannerRef}
            onAction={onProblemAction}
          />
        ) : null}

        <div className="rounded-card border border-outline bg-surface-panel p-4">
          <StatementFileCard
            fileName={state.file.name}
            meta={`${labels.review.fileMeta(formatFileSize(state.file.size), accountName, period)}${
              state.columns && state.columns.suggestedFields.length > 0 ? ` · ${labels.review.matchedByName}` : ''
            }`}
            // On phone "Wstecz" in the footer covers it.
            action={<Button variant="secondary" size="sm" className="max-sm:hidden" onClick={onReplace}>{labels.replaceFile}</Button>}
          />
        </div>

        {/* On phone three tiles in one row; the rows read total is in the list count. */}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
          <MetricCard
            compact
            label={labels.review.rowsRead}
            value={String(totals.rowsRead)}
            hint={totals.cannotImport > 0 ? labels.review.cannotImportMeta(totals.cannotImport) : undefined}
            className="max-sm:hidden"
          />
          <MetricCard
            compact
            label={labels.review.willBeAdded}
            value={String(totals.willBeAdded)}
            hint={
              totals.tabs.new === 0
                ? labels.review.nothingNewMeta
                : labels.review.moneyInOut(formatMoney(totals.moneyIn / 100), formatMoney(totals.moneyOut / 100))
            }
            accent="primary"
          />
          <MetricCard
            compact
            label={labels.review.alreadyInLedger}
            value={String(totals.alreadyInLedger)}
            hint={labels.review.alreadyInLedgerMeta}
          />
          <MetricCard
            compact
            label={labels.review.needCategory}
            value={String(totals.needCategory)}
            hint={totals.willBeAdded === 0 ? labels.review.nothingToPickMeta : labels.review.needCategoryMeta}
            accent={totals.needCategory > 0 ? 'warning' : 'default'}
          />
        </div>

        {reconciliation ? (
          <Banner tone="success" icon={<AppIcon name="check" />}>
            {labels.review.balancesAgree(
              formatMoney(reconciliation.openingBalance),
              formatMoney(Math.round((Number(reconciliation.closingBalance) - Number(reconciliation.openingBalance)) * 100) / 100),
              formatMoney(reconciliation.closingBalance),
            )}
          </Banner>
        ) : (
          <Banner tone="info" icon={<AppIcon name="alert" />}>{labels.review.balanceNotAvailable}</Banner>
        )}

        {allAlreadyInLedger ? (
          <Banner tone="info" icon={<AppIcon name="alert" />}>
            <p className="font-semibold text-foreground">{labels.review.everythingInLedgerTitle}</p>
            <p className="mt-1">{formatCount(totals.alreadyInLedger, labels.review.everythingInLedgerBody)(totals.alreadyInLedger, accountName)}</p>
            <Button variant="secondary" className="mt-3" onClick={onReplace}>{labels.replaceFile}</Button>
          </Banner>
        ) : null}

        {/* The tabs never shrink; the note wraps beside them or moves to its own line. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <SegmentedControl
            label={labels.review.columns.status}
            options={tabs.map((tabName) => ({ value: tabName, label: `${labels.review.tabs[tabName]} (${totals.tabs[tabName]})` }))}
            value={tab}
            onChange={setTab}
            className="max-w-full shrink-0"
          />
          <p className="min-w-0 flex-1 basis-64 text-sm text-foreground-secondary">{labels.review.categoriesSource}</p>
        </div>

        {tabRows.length === 0 ? (
          <EmptyState
            title={labels.review.noNewTitle}
            description={formatCount(totals.rowsRead, labels.review.noNewBody)(totals.rowsRead, accountName)}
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
            <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted">{labels.review.shownCount(tabRows.length, totals.rowsRead)}</p>
          </>
        )}

        <StatementImportFooter
          hint={
            <div className="space-y-1">
              <p role={isCommitting ? 'status' : undefined} className="line-clamp-2">{footerText}</p>
              {/* On phone the metrics and the list already say this, so the bar keeps one line. */}
              {totals.cannotImport > 0 ? <p className="max-sm:hidden">{labels.footer.cannotImport(totals.cannotImport)}</p> : null}
              {notImported > 0 ? <p className="max-sm:hidden">{formatCount(notImported, labels.footer.unticked)(notImported)}</p> : null}
            </div>
          }
        >
          <Button variant="ghost" onClick={onBack}>{labels.back}</Button>
          <Button onClick={onCommit} disabled={totals.willBeAdded === 0 || problem?.blocking === true} loading={isCommitting}>
            {isCommitting
              ? labels.importing(totals.willBeAdded, payment(totals.willBeAdded))
              : totals.willBeAdded === 0
                ? labels.importNothing
                : labels.importPayments(totals.willBeAdded, payment(totals.willBeAdded))}
          </Button>
        </StatementImportFooter>

        <StatementCategoryPicker
          row={pickerRow}
          categories={categories}
          currentCategoryId={pickerCategoryId}
          onPick={(categoryId) => {
            if (pickerRowIndex !== null) onCategoryPicked(pickerRowIndex, categoryId);
            setPickerRowIndex(null);
          }}
          onClose={() => setPickerRowIndex(null)}
        />
      </fieldset>
    </div>
  );
}
