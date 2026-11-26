'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { API_BASE } from '../../../../../lib/api-base';
import type { HouseholdAccount } from '../../../../../lib/api-types';
import { t } from '../../../../../lib/translations';
import { Button } from '../../../../../components/atoms/Button';
import { ErrorState } from '../../../../../components/molecules/ErrorState';

interface StatementPreview {
  importId: string;
  currency: string;
  rows: Array<{
    index: number;
    date: string;
    amount: string;
    payee: string;
    bankDescription: string | null;
    issue: 'INVALID_ROW' | 'POSSIBLE_DUPLICATE' | null;
  }>;
}

const labels = t.household.ledger.statementImport;
const columnFields = ['date', 'amount', 'payee', 'description', 'currency'] as const;
const inputStyle = 'rounded-control border border-outline bg-surface-panel px-3 py-2 text-foreground';

export function ImportStatementForm({ householdId, accounts }: { householdId: string; accounts: HouseholdAccount[] }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [separator, setSeparator] = useState(',');
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState({ date: '', amount: '', payee: '', description: '', currency: '' });
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [selection, setSelection] = useState<number[]>([]);
  const [createdCount, setCreatedCount] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCsv = file?.name.toLowerCase().endsWith('.csv');
  const ledgerUrl = `/household/ledger?accountId=${encodeURIComponent(accountId)}`;

  const resetPreview = () => {
    setPreview(null);
    setHeaders([]);
    setMapping({ date: '', amount: '', payee: '', description: '', currency: '' });
    setSelection([]);
    setError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file || !accountId || submitting) return;
    setSubmitting(true);
    setError(null);
    const endpoint = `${API_BASE}/households/${householdId}/statement-imports`;

    try {
      const formData = new FormData();
      formData.append('accountId', accountId);
      formData.append('file', file);
      if (isCsv) {
        formData.append('separator', separator);
        for (const field of columnFields) {
          if (mapping[field] !== '') formData.append(field, mapping[field]);
        }
      }
      const response = await fetch(`${endpoint}/${preview ? 'confirm' : 'preview'}`, {
        method: 'POST',
        credentials: 'include',
        ...(preview ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ importId: preview.importId, selection }),
        } : { body: formData }),
      });
      if (!response.ok) {
        const failure: { code?: string } = await response.json().catch(() => ({}));
        const code = failure.code ?? '';
        if (code === 'IMPORT_EXPIRED' || code === 'NEW_DUPLICATES' || code === 'IMPORT_CONFLICT') {
          setPreview(null);
          setSelection([]);
        }
        const message = Object.hasOwn(labels.errors, code) ? labels.errors[code as keyof typeof labels.errors].body : labels.genericError;
        setError(message);
        return;
      }
      if (preview) {
        const result: { createdCount: number } = await response.json();
        setCreatedCount(result.createdCount);
        return;
      }
      const result: StatementPreview | { headers: string[] } = await response.json();
      if ('headers' in result) {
        setHeaders(result.headers);
        return;
      }
      setPreview(result);
      setSelection(result.rows.filter((row) => row.issue === null).map((row) => row.index));
    } catch {
      setError(labels.genericError);
    } finally {
      setSubmitting(false);
    }
  };

  if (!accounts.length) {
    return <p>{labels.noAccounts} <Link className="underline" href="/household/settings/accounts">{labels.accountsLink}</Link></p>;
  }

  if (createdCount !== null) {
    return <div className="space-y-4 rounded-card border border-outline bg-surface-panel p-5">
      <p role="status">{labels.success(createdCount)}</p>
      <Link className="underline" href={ledgerUrl}>{labels.openLedger}</Link>
    </div>;
  }

  const missingMapping = headers.length > 0 && (!mapping.date || !mapping.amount || !mapping.payee);
  const submitLabel = preview ? labels.confirm : isCsv && !headers.length ? labels.readColumns : labels.preview;

  return (
    <form onSubmit={submit} className="space-y-5 rounded-card border border-outline bg-surface-panel p-5 sm:p-6">
      {error && <ErrorState message={error} />}
      <fieldset disabled={submitting} className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1">
          {labels.account}
          <select className={inputStyle} value={accountId} onChange={(event) => { setAccountId(event.target.value); resetPreview(); }}>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1">
          {labels.file}
          <input type="file" accept=".csv,.pdf" aria-describedby="statement-file-hint" onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            resetPreview();
          }} />
          <span id="statement-file-hint" className="text-sm text-foreground-secondary">{labels.fileHint}</span>
        </label>
        {isCsv && <label className="grid gap-1">
          {labels.separator}
          <select className={inputStyle} value={separator} onChange={(event) => { setSeparator(event.target.value); resetPreview(); }}>
            <option value=",">{labels.comma}</option>
            <option value=";">{labels.semicolon}</option>
          </select>
        </label>}
        {headers.length > 0 && columnFields.map((field) => <label key={field} className="grid gap-1">
          {labels[field]}
          <select className={inputStyle} value={mapping[field]} onChange={(event) => {
            setMapping({ ...mapping, [field]: event.target.value });
            setPreview(null);
            setSelection([]);
          }}>
            <option value="">{field === 'currency' ? labels.currencyAuto : field === 'description' ? labels.skip : labels.columnPlaceholder}</option>
            {headers.map((header, index) => <option key={index} value={index}>{header || index + 1}</option>)}
          </select>
        </label>)}
      </fieldset>

      {preview && <ul aria-label={labels.preview} className="divide-y divide-outline border-y border-outline">
        {preview.rows.map((row) => <li key={row.index} className="py-3">
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1" aria-label={labels.selectRow(row.index + 1, row.payee)}
              disabled={submitting || row.issue === 'INVALID_ROW'} checked={selection.includes(row.index)}
              onChange={(event) => setSelection(event.target.checked
                ? [...selection, row.index] : selection.filter((index) => index !== row.index))} />
            <span className="grid min-w-0 flex-1 gap-1 break-words sm:grid-cols-[8rem_minmax(0,1fr)_8rem]">
              <span>{row.date}</span>
              <span>{row.payee}{row.bankDescription && <span className="block text-sm text-foreground-secondary">{row.bankDescription}</span>}
                {row.issue && <span className="block text-sm font-medium">{row.issue === 'INVALID_ROW' ? labels.invalidRow : labels.duplicate}</span>}
              </span>
              <span className="tabular-nums">{row.amount} {preview.currency}</span>
            </span>
          </label>
        </li>)}
      </ul>}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-outline pt-5">
        <Link className="px-3 py-2 underline" href="/household/ledger">{t.household.transactionForm.cancel}</Link>
        <Button type="submit" disabled={!file || !accountId || submitting || missingMapping || (!!preview && !selection.length)}>
          {submitting ? labels.processing : submitLabel}
        </Button>
      </div>
    </form>
  );
}
