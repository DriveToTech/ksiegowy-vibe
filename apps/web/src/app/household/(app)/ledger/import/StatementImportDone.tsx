'use client';

import type { Ref } from 'react';
import { Button } from '../../../../../components/atoms/Button';
import { Banner } from '../../../../../components/molecules/Banner';
import { MetricCard } from '../../../../../components/molecules/MetricCard';
import { formatCount, formatMoney } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';
import type { StatementImportState } from './statement-import-state';

const labels = t.household.ledger.statementImport;

interface StatementImportDoneProps {
  state: Extract<StatementImportState, { phase: 'done' }>;
  accountName: string;
  headingRef: Ref<HTMLHeadingElement>;
}

export function StatementImportDone({ state, accountName, headingRef }: StatementImportDoneProps) {
  const { receipt, accountId } = state;
  const addedCount = receipt.createdCount + (receipt.linkedCount ?? 0);
  const skippedCount = receipt.skippedCount ?? 0;
  const uncategorizedCount = receipt.uncategorizedCount ?? 0;
  const matchesStatement = state.preview.reconciliation?.closingBalance === receipt.accountBalance;
  const categoriseNowHref = `/household/ledger?accountId=${encodeURIComponent(accountId)}&importBatchId=${encodeURIComponent(receipt.importBatchId)}&uncategorized=true`;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight text-foreground outline-none">
          {labels.done.title(addedCount, formatCount(addedCount, labels.nouns.payment))}
        </h2>
        <p className="text-sm text-foreground-secondary">{labels.done.balance(accountName, formatMoney(receipt.accountBalance))}</p>
        {(receipt.linkedCount ?? 0) > 0 ? <p className="text-sm text-foreground-secondary">{labels.done.linked(receipt.linkedCount ?? 0)}</p> : null}
        {skippedCount > 0 ? (
          <p className="text-sm text-foreground-secondary">{labels.done.skipped(skippedCount, formatCount(skippedCount, labels.nouns.skippedItem))}</p>
        ) : null}
        <p className="text-sm text-muted">{labels.done.importedFrom(state.fileName, accountName)}</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <MetricCard label={labels.done.added} value={String(addedCount)} accent="primary" />
        <MetricCard label={labels.done.skippedLabel} value={String(skippedCount)} />
        <MetricCard
          label={labels.done.closingBalance}
          value={formatMoney(receipt.accountBalance)}
          hint={matchesStatement ? labels.done.matchesStatement : undefined}
        />
      </div>

      {uncategorizedCount > 0 ? (
        <Banner tone="warning" className="space-y-3">
          <p className="font-semibold text-foreground">{labels.done.needCategoryTitle(uncategorizedCount, formatCount(uncategorizedCount, labels.nouns.payment))}</p>
          <p>{labels.done.needCategoryBody}</p>
          <Button href={categoriseNowHref}>{labels.done.categoriseNow}</Button>
        </Banner>
      ) : (
        <Banner tone="success">{labels.done.allCategorised}</Banner>
      )}

      <Button variant="secondary" href={`/household/ledger?accountId=${encodeURIComponent(accountId)}`}>{labels.backToLedger}</Button>
    </div>
  );
}
