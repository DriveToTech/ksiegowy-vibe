import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/auth';

const viewports = [{ width: 1440, height: 1000 }, { width: 390, height: 844 }];
const conversation = { id: 'conversation', title: 'Gate', provider: 'OPENAI', model: 'configured-model', createdAt: '2026-09-19T12:00:00.000Z' };

function answerStream(companyId: string) {
  const answer = { status: 'answered', shortAnswer: `Answer for ${companyId}`, explanation: 'Record summary only.', assumptions: [], questions: [], sources: [], calculations: [],
    evidence: [{ id: 'evidence-1', kind: 'outgoing', title: 'FV/1', status: 'ISSUED', currency: 'PLN', gross: '123.00', vat: '23.00', updatedAt: '2026-09-19T12:00:00.000Z' }],
    provenance: { companyId, environment: 'TEST', period: '2026-09', provider: 'OPENAI', model: 'configured-model', generatedAt: '2026-09-19T12:00:00.000Z', recordsIncluded: true, evidenceTruncated: false, sourceVersion: 'none', sourceReviewMethod: 'not-applicable' } };
  return `event: answer\ndata: ${JSON.stringify(answer)}\n\nevent: done\ndata: {}\n\n`;
}

// Routes the advisor API of any company; `taxCoveredPeriods` drives taxSourceCoverage for the requested ?period.
async function routeAdvisorApi(page: Page, options: { taxCoveredPeriods?: string[]; canManageConnections?: boolean } = {}) {
  const requests = { settingsCompanies: [] as string[], messageScopes: [] as unknown[], writes: [] as string[] };
  await page.route('**/companies/*/advisor/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const companyId = url.pathname.split('/')[2];
    if (request.method() !== 'GET') requests.writes.push(`${request.method()} ${url.pathname}`);
    if (url.pathname.endsWith('/settings')) {
      requests.settingsCompanies.push(companyId);
      const period = url.searchParams.get('period');
      return route.fulfill({ json: { enabled: true, canManagePolicy: false, canManageConnections: options.canManageConnections ?? true, operatorEnabled: true, allowedProviders: ['OPENAI'], allowedConnectors: [], retentionDays: 30, ollamaAvailable: false, reviewedSourceCount: 0,
        connections: [{ provider: 'OPENAI', model: 'configured-model', hasCredential: true, testedAt: null }],
        ...(period && options.taxCoveredPeriods ? { taxSourceCoverage: { period, covered: options.taxCoveredPeriods.includes(period), sourceVersion: 'reviewed-2026' } } : {}) } });
    }
    if (url.pathname.endsWith('/connectors')) return route.fulfill({ json: { endpoint: 'https://api.example.com/advisor/mcp', clients: ['CHATGPT'],
      grants: [{ client: 'CHATGPT', environment: 'TEST', status: 'ACTIVE', expiresAt: '2099-01-01T00:00:00.000Z', lastUsedAt: null, revokedAt: null }] } });
    if (url.pathname.endsWith('/messages')) {
      requests.messageScopes.push(request.postDataJSON().scope);
      return route.fulfill({ contentType: 'text/event-stream', body: answerStream(companyId) });
    }
    if (url.pathname.endsWith('/conversations')) return route.fulfill({ json: request.method() === 'POST' ? conversation : [] });
    if (url.pathname.endsWith('/insights')) return route.fulfill({ json: null });
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
  return requests;
}

function advisorPanel(page: Page, width: number) {
  return width >= 1280 ? page.getByRole('complementary', { name: 'Doradca' }) : page.getByRole('dialog', { name: 'Doradca' });
}

function advisorTrigger(page: Page, width: number) {
  return width >= 1280 ? page.getByRole('banner').getByRole('button', { name: 'Doradca', exact: true }) : page.locator('nav').getByRole('button', { name: 'Doradca', exact: true });
}

for (const viewport of viewports) {
  test(`tax question kind follows reviewed source coverage of the selected period at ${viewport.width}px`, async ({ authenticatedPage: page }) => {
    await page.setViewportSize(viewport);
    const requests = await routeAdvisorApi(page, { taxCoveredPeriods: ['2026-10'] });
    await page.goto('/dashboard/advisor');
    const kind = page.getByLabel('Rodzaj pytania');
    const taxOption = kind.locator('option[value="tax"]');
    const note = page.locator('#advisor-tax-note');
    const textarea = page.locator('#advisor-question');
    const unavailable = 'Brak sprawdzonych przez AI źródeł podatkowych dla tego okresu.';
    // The first month is chosen in the briefing card; later changes go through the context row's "Zmień" fields.
    const prepare = async (month: string) => {
      await page.getByLabel('Miesiąc').fill(month);
      await page.getByRole('button', { name: 'Przygotuj pytanie' }).click();
    };
    const changePeriod = async (month: string) => {
      await page.getByRole('button', { name: 'Zmień', exact: true }).click();
      await page.getByLabel('Okres').fill(month);
    };

    // Retry until hydrated: the first click can land before React attaches handlers.
    await expect(async () => {
      await prepare('2026-10');
      await expect(page.getByRole('radio', { name: 'Dołącz dokumenty z 2026-10' })).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(taxOption).toHaveJSProperty('disabled', false);
    await expect(note).not.toContainText(unavailable);
    await kind.selectOption('tax');

    // Uncovered period: tax is disabled, the reason is announced and the selection falls back to records.
    await changePeriod('2026-09');
    await expect(taxOption).toHaveJSProperty('disabled', true);
    await expect(kind).toHaveValue('records');
    await expect(kind).toHaveAttribute('aria-describedby', 'advisor-tax-note');
    await expect(textarea).toHaveAttribute('aria-describedby', 'advisor-tax-note');
    await expect(note).toContainText(unavailable);
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', viewport.width);

    // Briefing needs company data; this question goes without it, so the scope stays records without records.
    await page.getByRole('radio', { name: 'Zapytaj bez danych firmy' }).click();
    await textarea.fill('Summarize these records');
    await page.getByRole('button', { name: 'Zapytaj', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Answer for test-company-id' })).toBeVisible();
    expect(requests.messageScopes).toEqual([{ questionKind: 'records', period: '2026-09', includeRecords: false }]);
    await expect(note).toContainText(unavailable);

    await changePeriod('2026-10');
    await expect(note).toBeEmpty();
    await expect(textarea).not.toHaveAttribute('aria-describedby');
  });
}

test('switching company clears the previous advisor conversation and reads the new company', async ({ multiCompanyPage: page }) => {
  await page.setViewportSize(viewports[0]);
  const requests = await routeAdvisorApi(page);
  await page.goto('/dashboard');
  await advisorTrigger(page, 1440).click();
  const panel = advisorPanel(page, 1440);
  await panel.locator('textarea').fill('Summarize these records');
  await panel.getByRole('button', { name: 'Zapytaj', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Answer for test-company-id' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Wybierz firmę' }).first().selectOption('second-company-id');
  await expect(page.getByRole('combobox', { name: 'Wybierz firmę' }).first()).toHaveValue('second-company-id');
  await advisorTrigger(page, 1440).click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Answer for test-company-id' })).toHaveCount(0);
  await expect(panel.getByText('Answer for test-company-id')).toHaveCount(0);
  await expect(panel.locator('textarea')).toHaveValue('');
  await expect.poll(() => requests.settingsCompanies).toContain('second-company-id');
  expect(requests.messageScopes).toHaveLength(1);
});

for (const viewport of viewports) {
  test(`viewer Explain only reads: suggestions are links and nothing is written at ${viewport.width}px`, async ({ viewerPage: page }) => {
    await page.setViewportSize(viewport);
    const requests = await routeAdvisorApi(page);
    const accountingWrites: string[] = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (request.method() !== 'GET' && pathname.startsWith('/companies/') && !pathname.includes('/advisor/')) accountingWrites.push(`${request.method()} ${pathname}`);
    });
    await page.goto('/dashboard/invoices/accepted-invoice-id');
    await page.getByRole('button', { name: 'Wyjaśnij z doradcą' }).click();
    const panel = advisorPanel(page, viewport.width);
    await panel.getByRole('radio', { name: /Dołącz ten dokument/ }).click();
    await panel.getByRole('button', { name: 'Zapytaj', exact: true }).click();
    await expect(panel.getByRole('heading', { name: 'Answer for test-company-id' })).toBeVisible();
    await panel.getByText('Dokumenty źródłowe (1)', { exact: true }).click();
    await expect(panel.getByRole('link', { name: /^FV\/1 123,00/ })).toHaveAttribute('href', '/dashboard/invoices/evidence-1');
    // Everything the advisor offers to act on is an anchor to an existing screen; no extra action buttons exist.
    await expect(panel.getByRole('button', { name: /zapisz|wystaw|zatwierdź|odrzuć|popraw/i })).toHaveCount(0);
    expect(requests.writes.sort()).toEqual([`POST /companies/test-company-id/advisor/conversations`, `POST /companies/test-company-id/advisor/conversations/conversation/messages`].sort());
    expect(accountingWrites).toEqual([]);
  });
}

for (const viewport of viewports) {
  test(`keyboard shortcut opens the advisor, Escape closes it and focus returns at ${viewport.width}px`, async ({ authenticatedPage: page }) => {
    await page.setViewportSize(viewport);
    await routeAdvisorApi(page);
    await page.goto('/dashboard');
    const trigger = advisorTrigger(page, viewport.width);
    const panel = advisorPanel(page, viewport.width);
    // The shortcut listener is attached in a passive effect, so a hydrated trigger (`__reactProps$`, set while React
    // still renders) does not prove it is wired. AppHeader's passive effect sets --app-header-height in the same commit.
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--app-header-height'))).not.toBe('');
    await trigger.focus();

    await page.keyboard.press('Control+j');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();

    // Cmd+J opens and the same shortcut toggles it closed again, restoring focus.
    await page.keyboard.press('Meta+j');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Meta+j');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

for (const viewport of viewports) {
  test(`viewer cannot save connections or grant access but can disconnect and revoke at ${viewport.width}px`, async ({ authenticatedPage: page }) => {
    await page.setViewportSize(viewport);
    const requests = await routeAdvisorApi(page, { canManageConnections: false });
    await page.goto('/dashboard/settings?section=advisor');
    const settings = page.locator('#settings-panel');
    const roleReason = 'Tylko administrator lub księgowy może zapisywać połączenia i udzielać dostępu.';

    await expect(settings.getByRole('button', { name: 'Zapisz połączenie' })).toBeDisabled();
    await expect(settings.getByText(roleReason, { exact: false }).first()).toBeVisible();
    await expect(settings.getByRole('region', { name: 'Sprawdzenie' }).getByRole('button', { name: 'Odłącz' })).toBeEnabled();

    await settings.getByRole('button', { name: /Rozmowa w ChatGPT lub Claude/ }).click();
    await expect(settings.getByRole('button', { name: 'Zezwól na odczyt' })).toBeDisabled();
    await expect(settings.locator('#advisor-grant-reason')).toContainText(roleReason);
    await expect(settings.getByRole('button', { name: 'Cofnij zgodę' })).toBeEnabled();
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', viewport.width);
    expect(requests.writes).toEqual([]);
  });
}
