import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Builder } from 'builder-pattern';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecentStatementImport } from '@ksiegowy/types/household-statement-import';
import { RecentStatementImports } from './RecentStatementImports';

describe('RecentStatementImports()', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the Warsaw calendar day of the confirmation, not the UTC one', () => {
    vi.useFakeTimers({ now: new Date('2026-12-05T12:00:00.000Z') });
    const recentImport = Builder<RecentStatementImport>()
      .importId('import-1')
      .accountId('account-1')
      .confirmedAt('2026-11-25T23:30:00.000Z')
      .periodStart('2026-10-01')
      .rowCount(46)
      .createdCount(44)
      .linkedCount(0)
      .build();

    const markup = renderToStaticMarkup(createElement(RecentStatementImports, { recentImports: [recentImport], accounts: [] }));

    expect(markup).toContain('dodano 44 · pominięto 2 · 26.11</p>');
  });
});
