import { createHmac } from 'node:crypto';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';

const apiUrl = 'http://localhost:3199';

test.skip(process.env.STATEMENT_IMPORT_E2E !== 'true', 'Requires the real API, PostgreSQL and Poppler');

test.beforeEach(async ({ page }) => {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = {
    sub: 'statement-import-browser-user',
    email: 'statement-import-browser@example.test',
    name: 'Statement Import',
    companies: [],
    exp: Math.floor(Date.now() / 1000) + 300,
  };
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`;
  const signature = createHmac('sha256', 'statement-import-browser-signing-secret').update(unsigned).digest('base64url');
  const token = `${unsigned}.${signature}`;
  const headers = { Authorization: `Bearer ${token}` };
  const householdResponse = await page.request.post(`${apiUrl}/households`, {
    headers,
    data: { name: 'Dom testowy importu' },
  });
  expect(householdResponse.status(), await householdResponse.text()).toBe(201);
  const household = await householdResponse.json();
  const accountResponse = await page.request.post(`${apiUrl}/households/${household.id}/accounts`, {
    headers,
    data: { name: 'Rachunek do importu', type: 'CURRENT', openingBalance: '0.00' },
  });
  expect(accountResponse.status(), await accountResponse.text()).toBe(201);
  await page.context().addCookies([
    { name: 'auth_token', value: token, domain: 'localhost', path: '/' },
    { name: 'active_household', value: household.id, domain: 'localhost', path: '/' },
    { name: 'active_mode', value: 'personal', domain: 'localhost', path: '/' },
  ]);
  await page.goto('/household/ledger/import');
});

test('imports selected CSV rows after mapping and confirmation', async ({ page }) => {
  await page.getByLabel('Wyciąg PDF lub CSV').setInputFiles({
    name: 'statement.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Data;Kwota;Kontrahent;Waluta\n2026-11-01;-12,50;Test Market;PLN\n2026-11-02;;Invalid Market;PLN'),
  });
  await page.getByLabel('Separator CSV').selectOption(';');
  await page.getByRole('button', { name: 'Odczytaj kolumny' }).click();
  await page.getByRole('combobox', { name: 'Data', exact: true }).selectOption('0');
  await page.getByRole('combobox', { name: 'Kwota', exact: true }).selectOption('1');
  await page.getByRole('combobox', { name: 'Kontrahent', exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByText('-12.50 PLN')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Wybierz pozycję 2' })).toBeDisabled();
  const confirmationResponse = page.waitForResponse((response) => response.url().endsWith('/statement-imports/confirm'));
  await page.getByRole('button', { name: 'Zapisz wybrane transakcje' }).click();
  const confirmation = await confirmationResponse;
  expect(confirmation.ok(), await confirmation.text()).toBe(true);
  const selection = confirmation.request().postDataJSON();
  const receipt = await confirmation.json();
  const retries = await Promise.all(Array.from({ length: 2 }, () => page.request.post(confirmation.url(), {
    headers: { Origin: 'http://localhost:3200' },
    data: selection,
  })));
  for (const retry of retries) {
    expect(retry.ok(), await retry.text()).toBe(true);
    expect(await retry.json()).toEqual(receipt);
  }
  await expect(page.getByRole('status')).toContainText('Zapisano pozycje: 1.');
  await page.getByRole('link', { name: 'Zobacz transakcje' }).click();
  await expect(page).toHaveURL(/\/household\/ledger\?accountId=/);
  await expect(page.getByRole('link', { name: 'Test Market', exact: true })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Invalid Market', exact: true })).toHaveCount(0);
});

test('imports both pages of a text PDF and displays them in the ledger', async ({ page }) => {
  await page.getByLabel('Wyciąg PDF lub CSV').setInputFiles(resolve('tests/fixtures/statements/text-statement.pdf'));
  await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByText('-12.50 PLN')).toBeVisible();
  await expect(page.getByText('20.00 PLN')).toBeVisible();
  const ledger = await page.context().newPage();
  await ledger.goto('/household/ledger');
  await expect(ledger.getByRole('link', { name: 'Test Market', exact: true })).toHaveCount(0);
  await ledger.close();
  await page.getByRole('button', { name: 'Zapisz wybrane transakcje' }).click();
  await expect(page.getByRole('status')).toContainText('Zapisano pozycje: 2.');
  await page.getByRole('link', { name: 'Zobacz transakcje' }).click();
  await expect(page.getByRole('link', { name: 'Test Market', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Test Publisher', exact: true })).toBeVisible();
});

test('reports an invalid PDF and leaves the ledger empty', async ({ page }) => {
  await page.getByLabel('Wyciąg PDF lub CSV').setInputFiles({
    name: 'invalid.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('invalid'),
  });
  await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByText('Nie udało się odczytać tego pliku PDF.')).toBeVisible();
  await page.getByRole('link', { name: 'Anuluj', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Test Market', exact: true })).toHaveCount(0);
});

test('rejects an explicitly different currency before creating a preview', async ({ page }) => {
  await page.getByLabel('Wyciąg PDF lub CSV').setInputFiles({
    name: 'foreign.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Data,Kwota,Kontrahent,Waluta\n2026-11-01,-12.50,Foreign Market,EUR'),
  });
  await page.getByRole('button', { name: 'Odczytaj kolumny' }).click();
  await page.getByRole('combobox', { name: 'Data', exact: true }).selectOption('0');
  await page.getByRole('combobox', { name: 'Kwota', exact: true }).selectOption('1');
  await page.getByRole('combobox', { name: 'Kontrahent', exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByText('Waluta wyciągu różni się od waluty gospodarstwa domowego.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zapisz wybrane transakcje' })).toHaveCount(0);
});
