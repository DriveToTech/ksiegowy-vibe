'use client';

import { StatementRowStatusChip } from '../../../../../components/molecules/StatusChip';
import type { StatementPreviewRow } from '@ksiegowy/types/household-statement-import';
import { formatDate, formatMoney } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';
import { StatementRowCategory } from './StatementRowCategory';

const labels = t.household.ledger.statementImport;

export interface StatementReviewRowsProps {
  rows: StatementPreviewRow[];
  selection: ReadonlySet<number>;
  categoryPicks: ReadonlyMap<number, string | null>;
  categoryNames: ReadonlyMap<string, string>;
  disabled: boolean;
  onToggle: (index: number) => void;
  onOpenPicker: (index: number) => void;
}

/** The desktop review table. The phone shows `StatementReviewList` from the same rows. */
export function StatementReviewTable({ rows, selection, categoryPicks, categoryNames, disabled, onToggle, onOpenPicker }: StatementReviewRowsProps) {
  return (
    <div className="hidden overflow-x-auto rounded-card border border-outline sm:block">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-outline text-xs uppercase tracking-[0.12em] text-muted">
            <th scope="col" className="w-12 py-2 pl-1"><span className="sr-only">{labels.review.columns.select}</span></th>
            <th scope="col" className="py-2 pr-4">{labels.review.columns.date}</th>
            <th scope="col" className="py-2">{labels.review.columns.payee}</th>
            <th scope="col" className="py-2">{labels.review.columns.category}</th>
            <th scope="col" className="py-2 text-right">{labels.review.columns.amount}</th>
            <th scope="col" className="py-2 pl-3 pr-4 text-right">{labels.review.columns.status}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-outline">
          {rows.map((row) => (
            <tr key={row.index} className={`min-h-11 ${selection.has(row.index) ? '' : 'text-muted'}`}>
              <td className="py-2 pl-1">
                {row.status === 'INVALID' ? null : (
                  <label className="inline-flex size-11 cursor-pointer items-center justify-center lg:size-8">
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
              </td>
              <td className="py-2 pr-4 tabular-nums">{formatDate(row.date, { omitCurrentYear: true })}</td>
              <td className="max-w-[18rem] break-words py-2">
                <span className="block font-medium text-foreground">{row.payee}</span>
                {row.bankDescription ? <span className="block text-xs text-foreground-secondary">{row.bankDescription}</span> : null}
                {row.status === 'INVALID' ? <span className="block text-xs text-error-ink">{labels.review.invalidReason}</span> : null}
                {row.status !== 'INVALID' && !selection.has(row.index) && row.status !== 'ALREADY_IN_LEDGER' ? (
                  <span className="block text-xs text-muted">{labels.review.untickedHint}</span>
                ) : null}
              </td>
              <td className="py-2">
                <StatementRowCategory
                  row={row}
                  categoryNames={categoryNames}
                  pick={categoryPicks.get(row.index)}
                  disabled={disabled || !selection.has(row.index)}
                  onOpenPicker={() => onOpenPicker(row.index)}
                />
              </td>
              <td className={`py-2 text-right tabular-nums ${Number(row.amount) < 0 ? 'text-error-ink' : 'text-success-ink'}`}>
                {row.status === 'INVALID' ? '—' : formatMoney(row.amount, { signed: true })}
              </td>
              <td className="py-2 pl-3 pr-4 text-right"><StatementRowStatusChip status={row.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
