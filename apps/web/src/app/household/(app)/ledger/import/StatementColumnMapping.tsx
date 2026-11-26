'use client';

import { Banner } from '../../../../../components/molecules/Banner';
import { Select } from '../../../../../components/atoms/Select';
import type { StatementColumnField } from '../../../../../lib/api-types';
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
  const firstMissingField = requiredFields.find((field) => columns.mapping[field] === undefined);

  return (
    <fieldset disabled={disabled} className="space-y-4">
      {firstMissingField ? (
        <Banner tone="info" className="space-y-1">
          <p className="font-semibold text-foreground">{labels.columnMapping.title}</p>
          <p>{labels.columnMapping.body(labels[firstMissingField])}</p>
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
        </label>
        {columnFields.map((field) => {
          const isRequired = requiredFields.includes(field);
          const mappedIndex = columns.mapping[field];
          const hint = columns.suggestedFields.includes(field)
            ? labels.columnMapping.matchedByName
            : isRequired && mappedIndex === undefined
              ? labels.columnMapping.required
              : null;
          return (
            <label key={field} className="grid gap-1 text-sm font-medium text-foreground">
              {labels[field]}
              <Select
                value={mappedIndex ?? ''}
                aria-invalid={isRequired && mappedIndex === undefined ? true : undefined}
                onChange={(event) => onColumnChosen(field, event.target.value === '' ? null : Number(event.target.value))}
              >
                <option value="">{field === 'currency' ? labels.currencyAuto : field === 'description' ? labels.skip : labels.columnPlaceholder}</option>
                {columns.headers.map((header, index) => (
                  <option key={index} value={index}>{header || index + 1}</option>
                ))}
              </Select>
              {hint ? <span className="text-xs font-normal text-muted">{hint}</span> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
