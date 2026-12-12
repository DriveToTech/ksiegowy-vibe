'use client';

import type { Ref } from 'react';
import { Button } from '../../../../../components/atoms/Button';
import { AppIcon } from '../../../../../components/icons/AppIcon';
import { Banner } from '../../../../../components/molecules/Banner';
import { MetricCard } from '../../../../../components/molecules/MetricCard';
import { formatCount, formatMoney } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';
import { StatementImportFooter } from './StatementImportFooter';
import { statementReviewTotals, type StatementImportState } from './statement-import-state';

const labels = t.household.ledger.statementImport;

interface StatementImportDoneProps {
  state: Extract<StatementImportState, { phase: 'done' }>;
  accountName: string;
  headingRef: Ref<HTMLHeadingElement>;
}

export function StatementImportDone({ state, accountName, headingRef }: StatementImportDoneProps) {
  const { receipt, accountId } = state;
  const addedCount = receipt.createdCount + (receipt.linkedCount ?? 0);
  const linkedCount = receipt.linkedCount ?? 0;
  const skippedCount = receipt.skippedCount ?? 0;
  const uncategorizedCount = receipt.uncategorizedCount ?? 0;
  const matchesStatement = state.preview.reconciliation?.closingBalance === receipt.accountBalance;
  // The confirm fails instead of skipping rows, so the selection's money totals are what was added. Picks do not change them.
  const totals = statementReviewTotals(state.preview, state.selection, new Map());
  const categoriseNowHref = `/household/ledger?accountId=${encodeURIComponent(accountId)}&importBatchId=${encodeURIComponent(receipt.importBatchId)}&uncategorized=true`;

  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-col items-center gap-1 text-center">
          <span aria-hidden="true" className="mb-3 flex size-16 items-center justify-center rounded-full border border-success-border bg-success text-success-ink">
            <AppIcon name="check" className="size-7" />
          </span>
          <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-foreground outline-none">
            {labels.done.title(addedCount, formatCount(addedCount, labels.nouns.payment))}
          </h2>
          <p className="text-sm text-foreground-secondary">{labels.done.balance(accountName, formatMoney(receipt.accountBalance))}</p>
          {linkedCount > 0 ? <p className="text-sm text-foreground-secondary">{formatCount(linkedCount, labels.done.linked)(linkedCount)}</p> : null}
          {skippedCount > 0 ? (
            <p className="text-sm text-foreground-secondary">{labels.done.skipped(skippedCount, formatCount(skippedCount, labels.nouns.skippedItem))}</p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <MetricCard
            label={labels.done.added}
            value={String(addedCount)}
            hint={labels.review.moneyInOut(formatMoney(totals.moneyIn / 100), formatMoney(totals.moneyOut / 100))}
            accent="primary"
          />
          <MetricCard label={labels.done.skippedLabel} value={String(skippedCount)} hint={labels.done.skippedMeta} />
          <MetricCard
            label={labels.done.closingBalance}
            value={formatMoney(receipt.accountBalance)}
            hint={matchesStatement ? labels.done.matchesStatement : undefined}
          />
        </div>

        {uncategorizedCount > 0 ? (
          <Banner tone="warning" icon={<AppIcon name="warning" />}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-foreground">{formatCount(uncategorizedCount, labels.done.needCategoryTitle)(uncategorizedCount)}</p>
                <p className="mt-1">{labels.done.needCategoryBody}</p>
              </div>
              <Button variant="secondary" href={categoriseNowHref} className="shrink-0 self-start sm:self-center">{labels.done.categoriseNow}</Button>
            </div>
          </Banner>
        ) : (
          <Banner tone="success" icon={<AppIcon name="check" />}>{labels.done.allCategorised}</Banner>
        )}
      </div>

      <StatementImportFooter hint={<span className="max-sm:hidden">{labels.done.importedFrom(state.fileName, accountName)}</span>}>
        <Button href={`/household/ledger?accountId=${encodeURIComponent(accountId)}`}>{labels.backToLedger}</Button>
      </StatementImportFooter>
    </div>
  );
}
