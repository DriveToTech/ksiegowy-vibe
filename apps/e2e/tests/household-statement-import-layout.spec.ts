import { test, expect } from './fixtures/auth';
import {
  chooseStatementFile,
  csvFile,
  importPath,
  mockConfirm,
  mockPreview,
  pdfFile,
  problemBanner,
  reachReview,
  respondWithError,
  respondWithJson,
  sixStatusRows,
  statementHeadersBuilder,
  statementPreviewBuilder,
  statementPreviewRowBuilder,
  statementReceiptBuilder,
} from './fixtures/statement-import';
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

  test('closes the phone category sheet from the × and marks the picked category', async ({ authenticatedHouseholdOwnerPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(importPath);
    await reachReview(page, sixStatusRows());

    await page.getByRole('button', { name: 'Wybierz kategorię dla: Biedronka' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Groceries', exact: true }).click();
    await page.getByRole('button', { name: 'Wybierz kategorię dla: Biedronka' }).click();
    await expect(sheet.getByRole('button', { name: 'Groceries', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await sheet.getByRole('button', { name: 'Zamknij' }).click();

    await expect(sheet).toBeHidden();
  });

  test('keeps the phone review footer within 128px', async ({ authenticatedHouseholdOwnerPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(importPath);
    await reachReview(page, sixStatusRows());
    await page.getByRole('checkbox', { name: /: Orlen$/ }).uncheck();

    const footerBox = await page.locator('fieldset footer').boundingBox();

    expect(footerBox?.height).toBeLessThanOrEqual(128);
  });

  test('gives the table checkboxes a 44px target on a tablet', async ({ authenticatedHouseholdOwnerPage: page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(importPath);
    await reachReview(page, sixStatusRows());

    const tapTarget = await page.getByRole('checkbox', { name: /: Biedronka$/ }).locator('xpath=ancestor::label').boundingBox();

    expect(tapTarget?.width).toBeGreaterThanOrEqual(44);
    expect(tapTarget?.height).toBeGreaterThanOrEqual(44);
  });

  test('signs income so colour is never the only signal', async ({ authenticatedHouseholdOwnerPage: page }) => {
    await page.goto(importPath);
    await reachReview(page, [statementPreviewRowBuilder(0).payee('Wypłata').amount('1250.00').status('NEW').build()]);

    await expect(page.getByRole('row', { name: /Wypłata/ }).getByRole('cell', { name: '+1 250,00 zł' })).toBeVisible();
  });

  test('says nothing was saved in the footer after NEW_DUPLICATES', async ({ authenticatedHouseholdOwnerPage: page }) => {
    await page.goto(importPath);
    await reachReview(page, sixStatusRows());
    await mockConfirm(page, [(route) => respondWithError(route, 409, 'NEW_DUPLICATES')]);

    await page.getByRole('button', { name: 'Importuj 4 płatności' }).click();

    await expect(problemBanner(page)).toBeVisible();
    await expect(page.locator('fieldset footer')).toContainText('Nic nie zostało zapisane.');
  });

  test('shows a still progress bar while reading when the user prefers reduced motion', async ({ authenticatedHouseholdOwnerPage: page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockPreview(page, [() => new Promise<void>(() => undefined)]);
    await page.goto(importPath);
    await chooseStatementFile(page, pdfFile);

    await page.getByRole('button', { name: 'Pokaż podgląd' }).click();

    const progressBar = page.getByRole('progressbar', { name: 'Postęp odczytu' });
    await expect(progressBar).toBeVisible();
    expect(await progressBar.locator('div').evaluate((fill) => getComputedStyle(fill).animationName)).toBe('none');
  });

  test('keeps the CSV columns and offers a retry when the preview is rate limited after a manual mapping', async ({ authenticatedHouseholdOwnerPage: page }) => {
    const requestBodies = await mockPreview(page, [
      (route) => respondWithJson(route, 200, statementHeadersBuilder().suggestedMapping({ date: 0, amount: 1 }).build()),
      (route) => respondWithError(route, 429, 'RATE_LIMITED'),
      (route) => respondWithJson(route, 200, statementPreviewBuilder(sixStatusRows()).build()),
    ]);
    await page.goto(importPath);
    await chooseStatementFile(page, csvFile());
    await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
    await page.getByRole('combobox', { name: /^Kontrahent/ }).selectOption('2');

    await page.getByRole('button', { name: 'Pokaż podgląd' }).click();

    await expect(problemBanner(page)).toContainText('Zbyt wiele prób');
    await expect(page.getByRole('button', { name: 'Spróbuj ponownie' })).toBeFocused();
    await expect(page.getByRole('combobox', { name: /^Kontrahent/ })).toHaveValue('2');
    await expect(page.locator('footer').filter({ hasText: 'Spróbuj ponownie za chwilę albo zamień plik.' })).toBeVisible();
    await expect(page.locator('footer').getByText(/CSV/)).toHaveCount(0);
    await expect(page.getByText(/Nic nie zosta/)).toHaveCount(1);

    await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();

    await expect(page.getByRole('heading', { name: 'Przegląd' })).toBeFocused();
    expect(requestBodies[2]).toMatch(/name="payee"\r\n\r\n2\r\n/);
  });
});
