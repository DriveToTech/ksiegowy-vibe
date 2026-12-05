import { test, expect, type Page } from '@playwright/test';

// --primary and the --nav-active colour per theme and mode, as declared in apps/web/src/app/globals.css.
const accents = {
  light: { business: { primary: '#6d3ae0', navActive: '109, 58, 224' }, personal: { primary: '#0f6b45', navActive: '15, 107, 69' } },
  dark: { business: { primary: '#a78bfa', navActive: '167, 139, 250' }, personal: { primary: '#58cf9a', navActive: '88, 207, 154' } },
} as const;

type Theme = keyof typeof accents;
type Mode = keyof (typeof accents)['light'];

async function expectAccent(page: Page, theme: Theme, mode: Mode) {
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--primary').trim().toLowerCase()))
    .toBe(accents[theme][mode].primary);
}

/** The selected ModeSwitch tab paints var(--nav-active): a rendered gradient, not only a custom property. */
async function expectSelectedTab(page: Page, theme: Theme, mode: Mode) {
  const tab = page.getByRole('tab', { name: mode === 'business' ? 'Firma' : 'Dom', exact: true });
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(tab).toHaveCSS('background-image', new RegExp(`rgba\\(${accents[theme][mode].navActive},`));
  await expectAccent(page, theme, mode);
}

// A single test on purpose: 'both-modes-token' has a company in the mock API and creates its household here,
// through the UI, so the onboarding redirect is part of the flow.
test('the accent follows the mode through client-side navigation', async ({ page, context, baseURL }) => {
  await context.addCookies([
    { name: 'auth_token', value: 'both-modes-token', url: baseURL },
    { name: 'active_company', value: 'test-company-id', url: baseURL },
  ]);
  await page.goto('/dashboard');
  await expectSelectedTab(page, 'light', 'business');
  // Survives only while the document is never reloaded.
  await page.evaluate(() => { document.documentElement.dataset.sameDocument = 'true'; });

  // Mode switch -> server redirect into household onboarding.
  await page.getByRole('tab', { name: 'Dom', exact: true }).click();
  await expect(page).toHaveURL(/\/household\/onboarding\/household$/);
  await expectAccent(page, 'light', 'personal');

  await page.getByRole('textbox').fill('Dom testowy');
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/household\/onboarding\/accounts$/);
  await expectAccent(page, 'light', 'personal');

  // Plain link into the household shell.
  await page.locator('a[href="/household"]').filter({ has: page.getByRole('button') }).click();
  await expect(page).toHaveURL(/\/household$/);
  await expectSelectedTab(page, 'light', 'personal');

  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') await page.getByRole('button', { name: 'Włącz ciemny motyw' }).click();

    await page.getByRole('tab', { name: 'Firma', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expectSelectedTab(page, theme, 'business');

    await page.getByRole('tab', { name: 'Dom', exact: true }).click();
    await expect(page).toHaveURL(/\/household$/);
    await expectSelectedTab(page, theme, 'personal');

    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expectAccent(page, theme, 'business');

    await page.goForward();
    await expect(page).toHaveURL(/\/household$/);
    await expectAccent(page, theme, 'personal');
  }

  await expect(page.locator('html')).toHaveAttribute('data-same-document', 'true');
});
