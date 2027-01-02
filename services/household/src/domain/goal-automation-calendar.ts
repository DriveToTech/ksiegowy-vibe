// ponytail: cap missed automation catch-up at 36 calendar periods per rule;
// older periods can be replayed by a dedicated backfill if that becomes needed.
export const MAX_AUTOMATION_CATCH_UP_MONTHS = 36;

export const getWarsawDate = (asOfDate: Date): Date => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(asOfDate);
  const values = new Map(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return new Date(`${values.get('year')}-${values.get('month')}-${values.get('day')}T00:00:00.000Z`);
};

export const monthStart = (value: Date): Date => new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), 1));

export const monthEnd = (value: Date): Date => new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, 0));

export const monthKey = (value: Date): string => `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}`;
