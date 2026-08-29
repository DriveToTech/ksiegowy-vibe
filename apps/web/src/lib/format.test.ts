import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, formatPercentage, parseDecimalValue } from './format';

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
