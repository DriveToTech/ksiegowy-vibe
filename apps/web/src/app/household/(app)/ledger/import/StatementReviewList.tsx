'use client';

import { StatementRowStatusChip } from '../../../../../components/molecules/StatusChip';
import type { StatementPreviewRow } from '@ksiegowy/types/household-statement-import';
import { formatDate, formatMoney } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';
import { StatementRowCategory } from './StatementRowCategory';
import type { StatementReviewRowsProps } from './StatementReviewTable';

const labels = t.household.ledger.statementImport;

/** The phone list, grouped by what the user has to do. The desktop shows `StatementReviewTable`. */
export function StatementReviewList({ rows, selection, categoryPicks, categoryNames, disabled, onToggle, onOpenPicker }: StatementReviewRowsProps) {
  const groups: Array<{ key: string; title: string; rows: StatementPreviewRow[] }> = [
    { key: 'needCategory', title: labels.review.groups.needCategory, rows: rows.filter((row) => row.status === 'NEEDS_CATEGORY') },
    {
      key: 'new',
      title: labels.review.groups.new,
      rows: rows.filter((row) => row.status === 'NEW' || row.status === 'RULE' || row.status === 'MATCHES_COMMITMENT'),
    },
    { key: 'alreadyInLedger', title: labels.review.groups.alreadyInLedger, rows: rows.filter((row) => row.status === 'ALREADY_IN_LEDGER') },
    { key: 'cannotImport', title: labels.review.groups.cannotImport, rows: rows.filter((row) => row.status === 'INVALID') },
  ];

  return (
    <div className="space-y-5 sm:hidden">
      {groups
        .filter((group) => group.rows.length > 0)
        .map((group) => (
          <section key={group.key} aria-label={group.title} className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-[0.14em] text-muted">{group.title} ({group.rows.length})</h3>
            <ul className="space-y-2">
              {group.rows.map((row) => {
                // The same rule as the table: invalid and already recorded rows are never ticked, so they are not "unticked".
                const isUnticked = !selection.has(row.index) && row.status !== 'INVALID' && row.status !== 'ALREADY_IN_LEDGER';
                return (
                  <li
                    key={row.index}
                    className={`flex gap-1 rounded-card border bg-surface-panel pr-3 ${isUnticked ? 'border-dashed border-outline-control' : 'border-outline'}`}
                  >
                    {row.status === 'INVALID' ? (
                      <span className="w-12 shrink-0" />
                    ) : (
                      <label className="flex h-14 w-12 shrink-0 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          className="h-5 w-5"
                          aria-label={labels.selectRow(row.index + 1, row.payee)}
                          disabled={disabled}
                          checked={selection.has(row.index)}
                          onChange={() => onToggle(row.index)}
                        />
                      </label>
                    )}
                    <div className="min-w-0 flex-1 space-y-1 py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-words font-medium text-foreground">{row.payee}</span>
                        <span className={`shrink-0 tabular-nums ${Number(row.amount) < 0 ? 'text-error-ink' : 'text-success-ink'}`}>
                          {row.status === 'INVALID' ? '—' : formatMoney(row.amount, { signed: true })}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-secondary">
                        <span className="tabular-nums">{formatDate(row.date, { omitCurrentYear: true })}</span>
                        <span aria-hidden="true">·</span>
                        <StatementRowStatusChip status={row.status} />
                        <StatementRowCategory
                          row={row}
                          categoryNames={categoryNames}
                          pick={categoryPicks.get(row.index)}
                          disabled={disabled || !selection.has(row.index)}
                          onOpenPicker={() => onOpenPicker(row.index)}
                        />
                      </div>
                      {row.status === 'INVALID' ? <p className="text-xs text-error-ink">{labels.review.invalidReason}</p> : null}
                      {isUnticked ? <p className="text-xs text-muted">{labels.review.untickedHint}</p> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
    </div>
  );
}
