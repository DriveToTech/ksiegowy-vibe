import { test, expect } from './fixtures/auth';
import { importPath, mockConfirm, reachReview, respondWithJson, sixStatusRows, statementPreviewRowBuilder, statementReceiptBuilder } from './fixtures/statement-import';
import type { Page } from '@playwright/test';

const viewports = [
  { name: 'desktop', width: 1280, height: 980 },
  { name: 'phone', width: 390, height: 844 },
];

/** Scrolls the household scroller to the middle and measures where the sticky bar sits against the scroller's bottom edge. */
async function measureStickyBar(page: Page, stickyBarSelector: string) {
  return page.evaluate((selector) => {
    const scroller = document.querySelector<HTMLElement>('#household-content');
    const stickyBar = document.querySelector<HTMLElement>(selector);
    if (!scroller || !stickyBar) return null;
    scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) / 2;
    return {
      scrollable: scroller.scrollHeight > scroller.clientHeight,
      gap: scroller.getBoundingClientRect().bottom - stickyBar.getBoundingClientRect().bottom,
    };
  }, stickyBarSelector);
}

test.describe('statement import layout', () => {
  for (const viewport of viewports) {
    test(`keeps the review footer pinned to the bottom of the scroller on ${viewport.name}`, async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(importPath);
      const rows = Array.from({ length: 30 }, (_, index) => statementPreviewRowBuilder(index).build());
      await reachReview(page, rows);

      const measurement = await measureStickyBar(page, 'fieldset footer');

      expect(measurement?.scrollable).toBe(true);
      expect(Math.abs(measurement?.gap ?? Number.POSITIVE_INFINITY)).toBeLessThanOrEqual(1);
      await expect(page.getByRole('button', { name: /Importuj/ })).toBeInViewport();
    });
  }

  test('keeps the new payment action bar pinned to the bottom of the scroller on phone', async ({ authenticatedHouseholdOwnerPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/household/ledger/new');
    await expect(page.getByRole('main').locator('form')).toBeVisible();

    const measurement = await measureStickyBar(page, 'main form .sticky');

    expect(measurement?.scrollable).toBe(true);
    expect(Math.abs(measurement?.gap ?? Number.POSITIVE_INFINITY)).toBeLessThanOrEqual(1);
  });

  test('shows the reference panels on step 1 only', async ({ authenticatedHouseholdOwnerPage: page }) => {
    await page.goto(importPath);
    await expect(page.getByRole('heading', { name: 'Ostatnie importy' })).toBeVisible();

    await reachReview(page, sixStatusRows());
    await expect(page.getByRole('heading', { name: 'Ostatnie importy' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Co potrafimy odczytać' })).toHaveCount(0);

    await mockConfirm(page, [(route) => respondWithJson(route, 200, statementReceiptBuilder().build())]);
    await page.getByRole('button', { name: /^Importuj/ }).click();
    await expect(page.getByRole('heading', { name: /^Dodano/ })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Ostatnie importy' })).toHaveCount(0);
  });

  test('shows the recent import date without the year when it is from this year', async ({ authenticatedHouseholdOwnerPage: page }) => {
    await page.goto(importPath);

    // The mock import was confirmed on 25.11.2026.
    const expectedDate = new Date().getFullYear() === 2026 ? '25.11' : '25.11.2026';
    await expect(page.getByText(/dodano 44 · pominięto 2/)).toHaveText(`dodano 44 · pominięto 2 · ${expectedDate}`);
  });
});
