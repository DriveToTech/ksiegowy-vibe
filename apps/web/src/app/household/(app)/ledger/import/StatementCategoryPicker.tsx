'use client';

import { useState } from 'react';
import { Button } from '../../../../../components/atoms/Button';
import { Input } from '../../../../../components/atoms/Input';
import { NativeDialog } from '../../../../../components/atoms/NativeDialog';
import type { HouseholdCategory } from '../../../../../lib/api-types';
import { t } from '../../../../../lib/translations';

const labels = t.household.ledger.statementImport;

interface StatementCategoryPickerProps {
  /** The payee of the row being categorised. The dialog is closed when it is `null`. */
  payee: string | null;
  categories: HouseholdCategory[];
  currentCategoryId: string | null;
  onPick: (categoryId: string | null) => void;
  onClose: () => void;
}

export function StatementCategoryPicker({ payee, categories, currentCategoryId, onPick, onClose }: StatementCategoryPickerProps) {
  const [search, setSearch] = useState('');
  const normalizedSearch = search.trim().toLocaleLowerCase('pl-PL');
  const matchingCategories = categories.filter((category) => category.name.toLocaleLowerCase('pl-PL').includes(normalizedSearch));

  return (
    <NativeDialog
      open={payee !== null}
      title={labels.categoryPicker.title}
      description={payee ? labels.review.pickCategoryFor(payee) : undefined}
      sheet="mobile"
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
              className="flex min-h-11 w-full items-center px-2 text-left text-foreground hover:bg-surface-raised aria-pressed:font-semibold aria-pressed:text-primary"
              onClick={() => {
                setSearch('');
                onPick(category.id);
              }}
            >
              {category.name}
            </button>
          </li>
        ))}
      </ul>
      {matchingCategories.length === 0 ? <p className="text-sm text-muted">{labels.categoryPicker.empty}</p> : null}
      <div className="flex flex-wrap justify-end gap-3">
        <Button
          variant="secondary"
          onClick={() => {
            setSearch('');
            onPick(null);
          }}
        >
          {labels.categoryPicker.leaveForLater}
        </Button>
        <Button variant="ghost" onClick={onClose}>{labels.categoryPicker.close}</Button>
      </div>
    </NativeDialog>
  );
}
