import { describe, expect, it } from 'vitest';

import { parseCsvStatement } from './statement-import.service.js';

// ── parseCsvStatement() ───────────────────────────────────────────────────────

describe('parseCsvStatement()', () => {
  it('parses a simple CSV into rows of fields', () => {
    const result = parseCsvStatement('date,amount,payee\n2026-08-01,-49.99,Netflix\n2026-08-02,3200.00,Employer');

    expect(result).toEqual([
      ['date', 'amount', 'payee'],
      ['2026-08-01', '-49.99', 'Netflix'],
      ['2026-08-02', '3200.00', 'Employer']
    ]);
  });

  it('handles quoted fields with embedded commas and escaped quotes', () => {
    const result = parseCsvStatement('date,amount,payee\n2026-08-01,-10.00,"Shop, ""Downtown"" branch"');

    expect(result).toEqual([
      ['date', 'amount', 'payee'],
      ['2026-08-01', '-10.00', 'Shop, "Downtown" branch']
    ]);
  });
});

