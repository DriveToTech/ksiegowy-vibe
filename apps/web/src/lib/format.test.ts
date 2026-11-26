import { describe, expect, it } from 'vitest';
import { formatAccountNumberMask, formatCount, formatDate, formatFileSize, formatMoney, formatPercentage, parseDecimalValue } from './format';

describe('formatAccountNumberMask()', () => {
  it('keeps an already masked number', () => {
    expect(formatAccountNumberMask('•••• 4417')).toBe('•••• 4417');
  });

  it('returns only the last four digits of a full IBAN', () => {
    expect(formatAccountNumberMask('PL61 1090 1014 0000 0712 1981 2874')).toBe('•••• 2874');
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
});

describe('formatMoney()', () => {
  it('groups four-digit amounts with a thousands separator', () => {
    expect(formatMoney(1180.8).replace(/\s/g, ' ')).toBe('1 180,80 zł');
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
