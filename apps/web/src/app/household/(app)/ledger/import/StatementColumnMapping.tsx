'use client';

import { useEffect, useRef } from 'react';
import { Banner } from '../../../../../components/molecules/Banner';
import { Select } from '../../../../../components/atoms/Select';
import { AppIcon } from '../../../../../components/icons/AppIcon';
import type { StatementColumnField } from '@ksiegowy/types/household-statement-import';
import { t } from '../../../../../lib/translations';
import type { StatementColumns } from './statement-import-state';

const labels = t.household.ledger.statementImport;
const columnFields: StatementColumnField[] = ['date', 'amount', 'payee', 'description', 'currency'];
const requiredFields: StatementColumnField[] = ['date', 'amount', 'payee'];

interface StatementColumnMappingProps {
  columns: StatementColumns;
  disabled: boolean;
  onSeparatorChosen: (separator: ',' | ';') => void;
  onColumnChosen: (field: StatementColumnField, index: number | null) => void;
}

/** The manual mapping fallback. Columns the server matched by name are pre-filled and marked. */
export function StatementColumnMapping({ columns, disabled, onSeparatorChosen, onColumnChosen }: StatementColumnMappingProps) {
  const fieldsetReference = useRef<HTMLFieldSetElement>(null);
  const firstMissingField = requiredFields.find((field) => columns.mapping[field] === undefined);

  // The mapping mounts again after every read, so on mount the first missing column takes focus. Coming back from
  // the review every column is mapped, so nothing is focused.
  useEffect(() => {
    const missingSelect = fieldsetReference.current?.querySelector<HTMLSelectElement>('select[data-missing]');
    missingSelect?.focus({ preventScroll: true });
    missingSelect?.scrollIntoView({ block: 'center' });
  }, []);

  return (
    <fieldset ref={fieldsetReference} disabled={disabled} className="space-y-4">
      {firstMissingField ? (
        <Banner tone="warning" role="status" icon={<AppIcon name="alert" />}>
          <p className="font-semibold text-foreground">{labels.columnMapping.title}</p>
          <p className="mt-1">{labels.columnMapping.body(labels[firstMissingField])}</p>
        </Banner>
      ) : null}
      <legend className="text-base font-semibold text-foreground">
        {labels.columnMapping.heading} <span className="text-sm font-normal text-muted">{labels.columnMapping.usedOnce}</span>
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium text-foreground">
          {labels.separator}
          <Select value={columns.separator} onChange={(event) => onSeparatorChosen(event.target.value === ';' ? ';' : ',')}>
            <option value=",">{labels.comma}</option>
            <option value=";">{labels.semicolon}</option>
          </Select>
          {columns.separatorDetected ? (
            <span className="flex items-center gap-1.5 text-xs font-normal text-success-ink">
              <AppIcon name="check" aria-hidden="true" className="size-3.5 shrink-0" />
              {labels.columnMapping.separatorDetected}
            </span>
          ) : null}
        </label>
        {columnFields.map((field) => {
          const isRequired = requiredFields.includes(field);
          const mappedIndex = columns.mapping[field];
          const isMissing = isRequired && mappedIndex === undefined;
          return (
            <label key={field} className="grid gap-1 text-sm font-medium text-foreground">
              {labels[field]}
              <Select
                value={mappedIndex ?? ''}
                aria-required={isRequired || undefined}
                data-missing={isMissing || undefined}
                className="data-missing:border-warning-ink"
                onChange={(event) => onColumnChosen(field, event.target.value === '' ? null : Number(event.target.value))}
              >
                <option value="">{field === 'currency' ? labels.currencyAuto : field === 'description' ? labels.skip : labels.columnPlaceholder}</option>
                {columns.headers.map((header, index) => (
                  <option key={index} value={index}>{header || index + 1}</option>
                ))}
              </Select>
              {columns.suggestedFields.includes(field) ? (
                <span className="flex items-center gap-1.5 text-xs font-normal text-success-ink">
                  <AppIcon name="check" aria-hidden="true" className="size-3.5 shrink-0" />
                  {labels.columnMapping.matchedByName}
                </span>
              ) : null}
              {isMissing ? (
                <span className="flex items-center gap-1.5 text-xs font-normal text-warning-ink">
                  <AppIcon name="warning" aria-hidden="true" className="size-3.5 shrink-0" />
                  {labels.columnMapping.required}
                </span>
              ) : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
