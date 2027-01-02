import type { HouseholdAccount } from '@ksiegowy/types/household-ledger';
import { t } from './translations';

/**
 * Format a numeric string or number as Polish currency: "1 234,56 zł"
 */
/** `signed` adds a `+` to income, so colour is never the only signal of the direction. */
export function formatMoney(value: string | number, { signed = false }: { signed?: boolean } = {}): string {
  const num = typeof value === 'string' ? parseDecimalValue(value) : value;
  if (num === null || !Number.isFinite(num)) return '—';
  return num.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN', useGrouping: 'always', signDisplay: signed ? 'exceptZero' : 'auto' });
}

/**
 * Parse a decimal number typed with either a comma or a dot separator
 * (e.g. "1234,56" or "1234.56") into a number. Returns null for anything
 * that isn't a valid decimal, including empty input. Logical inverse of
 * formatMoney's numeric parsing.
 */
export function parseDecimalValue(value: string): number | null {
  const normalized = value.trim().replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

/** Return today's date in the local calendar for a date input. */
export function todayAsCalendarDate(): string {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

/**
 * Format an ISO date string (YYYY-MM-DD or full ISO) as dd.MM.yyyy.
 * With `omitCurrentYear`, a date in the current year is shown as dd.MM, which suits dense lists.
 */
export function formatDate(value: string | undefined | null, { omitCurrentYear = false }: { omitCurrentYear?: boolean } = {}): string {
  if (!value) return '—';
  const yearSuffix = (year: number) => (omitCurrentYear && year === new Date().getFullYear() ? '' : `.${year}`);
  const calendarDate = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (calendarDate) {
    const year = Number(calendarDate[1]);
    const month = Number(calendarDate[2]);
    const day = Number(calendarDate[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return value;
    return `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}${yearSuffix(year)}`;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}${yearSuffix(date.getFullYear())}`;
}

/**
 * Format an ISO timestamp in the viewer's time zone as dd.MM.yyyy, HH:mm
 */
export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (isNaN(date.getTime())) return value;
  return date.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * True when a due date is today or already in the past — the signal that
 * decides whether a "Termin" column/row should read as a warning (amber)
 * rather than the default muted style reserved for distant, non-urgent dates.
 */
export function isDueSoonOrOverdue(value: string | undefined | null): boolean {
  if (!value) return false;
  const calendarDate = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!calendarDate) return false;
  const dueYear = Number(calendarDate[1]);
  const dueMonth = Number(calendarDate[2]);
  const dueDay = Number(calendarDate[3]);
  const due = new Date(dueYear, dueMonth - 1, dueDay);
  if (due.getFullYear() !== dueYear || due.getMonth() !== dueMonth - 1 || due.getDate() !== dueDay) return false;
  const today = new Date();
  return due.getTime() <= new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
}

/** Format a percentage value using Polish decimal separators. */
export function formatPercentage(value: string | number, minimumFractionDigits = 0, maximumFractionDigits = 2): string {
  const number = typeof value === 'string' ? parseDecimalValue(value) : value;
  if (number === null || !Number.isFinite(number)) return '—';
  return `${number.toLocaleString('pl-PL', { minimumFractionDigits, maximumFractionDigits })}%`;
}

/** Format a backend-provided signed allocation drift without hiding its sign. */
export function formatSignedPercentagePoints(value: string | number): string {
  const number = typeof value === 'string' ? parseDecimalValue(value) : value;
  if (number === null || !Number.isFinite(number)) return '—';
  const sign = number > 0 ? '+' : '';
  return `${sign}${number.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p.`;
}

/** Show only the last four digits of an account number, never the full value: "•••• 1234". */
export function formatAccountNumberMask(mask: string | null): string | null {
  const lastFourDigits = mask ? /(\d{4})\D*$/.exec(mask)?.[1] : undefined;
  return lastFourDigits ? `••••\u00a0${lastFourDigits}` : null;
}

/** Format a byte count as "412 KB" or "7,8 MB". */
export function formatFileSize(bytes: number): string {
  const bytesPerMegabyte = 1024 * 1024;
  if (bytes < bytesPerMegabyte) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / bytesPerMegabyte).toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/** Pick the Polish plural form (1, 2-4, 5+) for a count: a noun, or a whole sentence builder. */
export function formatCount<Form>(count: number, forms: { one: Form; few: Form; many: Form }): Form {
  const pluralCategory = new Intl.PluralRules('pl-PL').select(count);
  if (pluralCategory === 'one') return forms.one;
  if (pluralCategory === 'few') return forms.few;
  return forms.many;
}

/**
 * The account picker's single badge chip (SHARED/CREDIT/PRIVATE/CASH occupy
 * the same slot in the design) — a plain function, not client-only, so both
 * the client AccountPicker and server-rendered pages (e.g. onboarding) can
 * call it directly.
 */
export function accountBadge(account: HouseholdAccount): { label: string; toneClass: string } {
  if (account.visibility === 'PRIVATE') {
    return { label: t.household.accountPicker.visibilityLabels.PRIVATE, toneClass: 'bg-surface-raised text-muted' };
  }
  if (account.type === 'CREDIT_CARD') {
    return { label: t.household.accountPicker.typeLabels.CREDIT_CARD, toneClass: 'bg-warning text-warning-ink' };
  }
  if (account.type === 'CASH') {
    return { label: t.household.accountPicker.typeLabels.CASH, toneClass: 'bg-surface-raised text-muted' };
  }
  return { label: t.household.accountPicker.visibilityLabels.SHARED, toneClass: 'bg-success text-success-ink' };
}
