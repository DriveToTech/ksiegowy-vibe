'use client';

import { Badge } from '../../../../../components/atoms/Badge';
import { Button } from '../../../../../components/atoms/Button';
import type { StatementPreviewRow } from '../../../../../lib/api-types';
import { t } from '../../../../../lib/translations';

const labels = t.household.ledger.statementImport;

interface StatementRowCategoryProps {
  row: StatementPreviewRow;
  categoryNames: ReadonlyMap<string, string>;
  /** `undefined` means "use the suggestion", `null` means "leave for later". */
  pick: string | null | undefined;
  disabled: boolean;
  onOpenPicker: () => void;
}

/**
 * The category control of one row, shared by the table and the phone list. A commitment row that already has
 * a category shows it read-only, because the server keeps the category of the matched transaction.
 */
export function StatementRowCategory({ row, categoryNames, pick, disabled, onOpenPicker }: StatementRowCategoryProps) {
  if (row.status === 'ALREADY_IN_LEDGER' || row.status === 'INVALID') return null;

  const commitmentName = row.status === 'MATCHES_COMMITMENT' ? labels.review.commitment(row.matchedCommitmentName ?? '') : null;
  if (row.status === 'MATCHES_COMMITMENT' && row.matchedCategoryId !== null) {
    const matchedCategoryName = categoryNames.get(row.matchedCategoryId);
    return (
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-foreground-secondary">{commitmentName}</span>
        {matchedCategoryName ? <Badge tone="draft" variant="tag">{matchedCategoryName}</Badge> : null}
      </span>
    );
  }

  const categoryId = pick === undefined ? row.suggestedCategoryId : pick;
  const categoryName = categoryId ? categoryNames.get(categoryId) : undefined;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {commitmentName ? <span className="text-sm text-foreground-secondary">{commitmentName}</span> : null}
      {categoryName ? (
        <Button variant="ghost" size="sm" disabled={disabled} aria-label={labels.review.pickCategoryFor(row.payee)} onClick={onOpenPicker}>
          {categoryName}
        </Button>
      ) : (
        // A 44px target on touch around the small "pick one" chip, 32px from `lg`.
        <button
          type="button"
          disabled={disabled}
          aria-label={labels.review.pickCategoryFor(row.payee)}
          onClick={onOpenPicker}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-chip outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 lg:min-h-8"
        >
          <span className="rounded-chip bg-warning px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-warning-ink">
            {labels.review.pickOne} <span aria-hidden="true">▾</span>
          </span>
        </button>
      )}
    </span>
  );
}
