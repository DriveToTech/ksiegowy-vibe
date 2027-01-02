'use client';

import { useState } from 'react';
import { Button } from '../../../../../components/atoms/Button';
import { Input } from '../../../../../components/atoms/Input';
import { NativeDialog } from '../../../../../components/atoms/NativeDialog';
import type { HouseholdCategory } from '@ksiegowy/types/household-ledger';
import type { StatementPreviewRow } from '@ksiegowy/types/household-statement-import';
import { formatDate, formatMoney } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';

const labels = t.household.ledger.statementImport;

interface StatementCategoryPickerProps {
  /** The row being categorised. The dialog is closed when it is `null`. */
  row: StatementPreviewRow | null;
  categories: HouseholdCategory[];
  currentCategoryId: string | null;
  onPick: (categoryId: string | null) => void;
  onClose: () => void;
}

export function StatementCategoryPicker({ row, categories, currentCategoryId, onPick, onClose }: StatementCategoryPickerProps) {
  const [search, setSearch] = useState('');
  const normalizedSearch = search.trim().toLocaleLowerCase('pl-PL');
  const matchingCategories = categories.filter((category) => category.name.toLocaleLowerCase('pl-PL').includes(normalizedSearch));

  return (
    <NativeDialog
      open={row !== null}
      title={labels.categoryPicker.title}
      description={
        row
          ? labels.categoryPicker.rowSummary(row.payee, formatDate(row.date, { omitCurrentYear: true }), formatMoney(row.amount, { signed: true }))
          : undefined
      }
      sheet="mobile"
      closeLabel={labels.categoryPicker.close}
      onClose={() => {
        setSearch('');
        onClose();
      }}
    >
      <Input
        type="search"
        data-dialog-initial-focus
        aria-label={labels.categoryPicker.search}
        placeholder={labels.categoryPicker.search}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <ul className="max-h-64 divide-y divide-outline overflow-y-auto">
        {matchingCategories.map((category) => (
          <li key={category.id}>
            <button
              type="button"
              aria-pressed={category.id === currentCategoryId}
              className="group flex min-h-11 w-full items-center justify-between gap-3 px-2 text-left text-foreground hover:bg-surface-raised aria-pressed:font-semibold"
              onClick={() => {
                setSearch('');
                onPick(category.id);
              }}
            >
              {category.name}
              {/* Drawn, not a native radio: arrow keys on radios would pick a category and close the sheet. */}
              <span aria-hidden="true" className="size-5 shrink-0 rounded-full border-2 border-outline-control group-aria-pressed:border-[6px] group-aria-pressed:border-primary" />
            </button>
          </li>
        ))}
      </ul>
      {matchingCategories.length === 0 ? <p className="text-sm text-muted">{labels.categoryPicker.empty}</p> : null}
      <Button
        variant="secondary"
        className="w-full"
        onClick={() => {
          setSearch('');
          onPick(null);
        }}
      >
        {labels.categoryPicker.leaveForLater}
      </Button>
    </NativeDialog>
  );
}
