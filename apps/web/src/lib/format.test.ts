import { describe, expect, it } from 'vitest';
import { formatAccountNumberMask, formatCount, formatDate, formatFileSize, formatMoney, formatPercentage, parseDecimalValue } from './format';
import { t } from './translations';

describe('formatAccountNumberMask()', () => {
  it('keeps an already masked number with a non-breaking space so it never wraps', () => {
    expect(formatAccountNumberMask('•••• 4417')).toBe('••••\u00a04417');
  });

  it('returns only the last four digits of a full IBAN', () => {
    expect(formatAccountNumberMask('PL61 1090 1014 0000 0712 1981 2874')).toBe('••••\u00a02874');
  });

  it('returns null without a four digit ending', () => {
    expect(formatAccountNumberMask(null)).toBeNull();
    expect(formatAccountNumberMask('abc')).toBeNull();
  });
});

describe('formatFileSize()', () => {
  it('uses kilobytes below one megabyte and megabytes with a decimal comma above', () => {
    expect(formatFileSize(412 * 1024)).toBe('412 KB');
    expect(formatFileSize(Math.round(7.8 * 1024 * 1024))).toBe('7,8 MB');
  });
});

describe('formatCount()', () => {
  const forms = { one: 'płatność', few: 'płatności', many: 'płatności' };
  const itemForms = { one: 'pozycja', few: 'pozycje', many: 'pozycji' };

  it('picks the Polish plural form', () => {
    expect(formatCount(1, itemForms)).toBe('pozycja');
    expect(formatCount(2, itemForms)).toBe('pozycje');
    expect(formatCount(5, itemForms)).toBe('pozycji');
    expect(formatCount(22, itemForms)).toBe('pozycje');
    expect(formatCount(5, forms)).toBe('płatności');
  });

  it('picks the whole statement import sentence so the noun and the verb agree with every count', () => {
    const { willBeAdded, unticked } = t.household.ledger.statementImport.footer;
    const sentences = (count: number) => [formatCount(count, willBeAdded)(count, 'BNP'), formatCount(count, unticked)(count)];

    expect([1, 2, 5, 12, 14, 22, 0].map(sentences)).toEqual([
      ['1 płatność zostanie dodana do: BNP.', '1 płatność odznaczono – nie zostanie zaimportowana.'],
      ['2 płatności zostaną dodane do: BNP.', '2 płatności odznaczono – nie zostaną zaimportowane.'],
      ['5 płatności zostanie dodanych do: BNP.', '5 płatności odznaczono – nie zostaną zaimportowane.'],
      ['12 płatności zostanie dodanych do: BNP.', '12 płatności odznaczono – nie zostaną zaimportowane.'],
      ['14 płatności zostanie dodanych do: BNP.', '14 płatności odznaczono – nie zostaną zaimportowane.'],
      ['22 płatności zostaną dodane do: BNP.', '22 płatności odznaczono – nie zostaną zaimportowane.'],
      ['0 płatności zostanie dodanych do: BNP.', '0 płatności odznaczono – nie zostaną zaimportowane.'],
    ]);
  });
});

describe('formatMoney()', () => {
  it('groups four-digit amounts with a thousands separator', () => {
    expect(formatMoney(1180.8).replace(/\s/g, ' ')).toBe('1 180,80 zł');
  });

  it('shows the sign of income and spending when signed', () => {
    expect(formatMoney('12.00', { signed: true }).replace(/\s/g, ' ')).toBe('+12,00 zł');
    expect(formatMoney(-84.2, { signed: true }).replace(/\s/g, ' ')).toBe('-84,20 zł');
    expect(formatMoney(0, { signed: true }).replace(/\s/g, ' ')).toBe('0,00 zł');
  });
});

it('parseDecimalValue accepts Polish grouping spaces and decimal comma', () => {
  expect(parseDecimalValue('1 234,56')).toBe(1234.56);
  expect(parseDecimalValue('1\u00a0234,56')).toBe(1234.56);
  expect(parseDecimalValue('1\u202f234,56')).toBe(1234.56);
});

it('parseDecimalValue rejects malformed non-empty input', () => {
  expect(parseDecimalValue('12,34,56')).toBeNull();
  expect(parseDecimalValue('12 zł')).toBeNull();
  expect(parseDecimalValue('')).toBeNull();
});

it('formatters use Polish decimal separators and preserve calendar dates', () => {
  expect(formatMoney('1\u00a0234,56').replace(/\s/g, ' ')).toBe('1 234,56 zł');
  expect(formatPercentage('7.4')).toBe('7,4%');
  expect(formatDate('2026-08-01T00:00:00.000Z')).toBe('01.08.2026');
});

describe('formatDate()', () => {
  it('leaves out the year of a date in the current year when asked', () => {
    const currentYear = new Date().getFullYear();

    expect(formatDate(`${currentYear}-11-03`, { omitCurrentYear: true })).toBe('03.11');
  });

  it('keeps the year of a date from another year', () => {
    expect(formatDate('2024-11-03', { omitCurrentYear: true })).toBe('03.11.2024');
  });
});
