import { createHmac } from 'node:crypto';
import { resolve } from 'node:path';
import { Builder } from 'builder-pattern';
import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { test as householdTest } from './fixtures/auth';

const apiUrl = 'http://localhost:3199';
const isRealApiRun = process.env.STATEMENT_IMPORT_E2E === 'true';
const importPath = '/household/ledger/import';
const sharedAccountId = 'test-household-account-shared-id';
const privateAccountId = 'test-household-account-private-id';
const groceriesCategoryId = 'test-household-id-category-groceries';
const transportCategoryId = 'test-household-id-category-transport';
const housingCategoryId = 'test-household-id-category-housing';
const importId = '6f1c2d3e-0000-4000-8000-000000000001';
const importBatchId = '6f1c2d3e-0000-4000-8000-000000000002';

interface PreviewRowBody {
  index: number;
  date: string;
  amount: string;
  payee: string;
  bankDescription: string | null;
  status: 'INVALID' | 'ALREADY_IN_LEDGER' | 'MATCHES_COMMITMENT' | 'RULE' | 'NEW' | 'NEEDS_CATEGORY';
  suggestedCategoryId: string | null;
  matchedCommitmentName: string | null;
  matchedCategoryId: string | null;
}

interface PreviewBody {
  importId: string;
  currency: string;
  accountBalance: string;
  reconciliation: { openingBalance: string; closingBalance: string } | null;
  rows: PreviewRowBody[];
}

interface HeadersBody {
  headers: string[];
  suggestedMapping: Record<string, number>;
}

interface ReceiptBody {
  importBatchId: string;
  createdCount: number;
  linkedCount: number;
  skippedCount: number;
  uncategorizedCount: number;
  accountBalance: string;
  periodStart: string;
  periodEnd: string;
}

const statementPreviewRowBuilder = (index: number) =>
  Builder<PreviewRowBody>()
    .index(index)
    .date('2026-11-03')
    .amount('-10.00')
    .payee(`Payee ${index + 1}`)
    .bankDescription(null)
    .status('NEW')
    .suggestedCategoryId(null)
    .matchedCommitmentName(null)
    .matchedCategoryId(null);

const statementPreviewBuilder = (rows: PreviewRowBody[]) =>
  Builder<PreviewBody>()
    .importId(importId)
    .currency('PLN')
    .accountBalance('4210.55')
    .reconciliation(null)
    .rows(rows);

const statementHeadersBuilder = () =>
  Builder<HeadersBody>().headers(['Data', 'Kwota', 'Kontrahent', 'Opis']).suggestedMapping({ date: 0, amount: 1, payee: 2, description: 3 });

const statementReceiptBuilder = () =>
  Builder<ReceiptBody>()
    .importBatchId(importBatchId)
    .createdCount(3)
    .linkedCount(1)
    .skippedCount(2)
    .uncategorizedCount(2)
    .accountBalance('4210.55')
    .periodStart('2026-11-01')
    .periodEnd('2026-11-30');

/** One row for each of the six statuses, in the order the review lists them. */
function sixStatusRows(): PreviewRowBody[] {
  return [
    statementPreviewRowBuilder(0).payee('Biedronka').amount('-84.20').status('NEEDS_CATEGORY').build(),
    statementPreviewRowBuilder(1).payee('Lidl').amount('-31.00').status('RULE').suggestedCategoryId(groceriesCategoryId).build(),
    statementPreviewRowBuilder(2).payee('Orlen').amount('-200.00').status('NEW').suggestedCategoryId(transportCategoryId).build(),
    statementPreviewRowBuilder(3)
      .payee('Czynsz')
      .amount('-1500.00')
      .status('MATCHES_COMMITMENT')
      .matchedCommitmentName('Czynsz')
      .matchedCategoryId(housingCategoryId)
      .build(),
    statementPreviewRowBuilder(4).payee('Allegro').amount('-59.99').status('ALREADY_IN_LEDGER').build(),
    statementPreviewRowBuilder(5).payee('Uszkodzony wiersz').status('INVALID').build(),
  ];
}

const corsHeaders = { 'Access-Control-Allow-Origin': 'http://localhost:3200', 'Access-Control-Allow-Credentials': 'true' };

function respondWithJson(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: 'application/json', headers: corsHeaders, body: JSON.stringify(body) });
}

function respondWithError(route: Route, status: number, code: string) {
  return respondWithJson(route, status, { statusCode: status, code, error: 'Error', message: code });
}

/** Answers every preview call with the next response of the list (the last one repeats) and records the request bodies. */
async function mockPreview(page: Page, responses: Array<(route: Route) => Promise<void>>) {
  const requestBodies: string[] = [];
  await page.route('**/statement-imports/preview', async (route) => {
    requestBodies.push(route.request().postData() ?? '');
    await responses[Math.min(requestBodies.length - 1, responses.length - 1)](route);
  });
  return requestBodies;
}

async function mockConfirm(page: Page, responses: Array<(route: Route) => Promise<void>>) {
  const requestBodies: unknown[] = [];
  await page.route('**/statement-imports/confirm', async (route) => {
    requestBodies.push(route.request().postDataJSON());
    await responses[Math.min(requestBodies.length - 1, responses.length - 1)](route);
  });
  return requestBodies;
}

/** The problem banner. Next.js adds its own empty `role="alert"` route announcer, which getByRole would also match. */
const problemBanner = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)');

const csvFile = (content = 'Data;Kwota;Kontrahent;Opis\n2026-11-03;-84,20;Biedronka;Zakupy') => ({
  name: 'listopad.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(content),
});

const pdfFile = { name: 'wyciag.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 placeholder') };

/** Drops a file and moves to the review step with the given rows. */
/**
 * Unlike a click, `setInputFiles` has nothing visible to wait for: before hydration the `change` event is lost.
 * React attaches its props to the element while hydrating it, so their presence means the handler is wired.
 */
async function chooseStatementFile(page: Page, file: Parameters<Locator['setInputFiles']>[0]) {
  const fileInput = page.locator('input[type="file"]');
  await expect.poll(() => fileInput.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps$')))).toBe(true);
  await fileInput.setInputFiles(file);
}

async function reachReview(page: Page, rows: PreviewRowBody[], reconciliation: PreviewBody['reconciliation'] = null) {
  await mockPreview(page, [(route) => respondWithJson(route, 200, statementPreviewBuilder(rows).reconciliation(reconciliation).build())]);
  await chooseStatementFile(page, pdfFile);
  await expect(page.getByRole('button', { name: 'Pokaż podgląd' })).toBeFocused();
  await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByRole('heading', { name: 'Przegląd' })).toBeFocused();
}

test.describe('statement import with the mock API', () => {
  test.skip(isRealApiRun, 'The real API run replaces the mock API');

  householdTest.describe('step 1: account and file', () => {
    householdTest('shows the masked account number and never the full number', async ({ isolatedHousehold }) => {
      const { page, householdIdentifier } = isolatedHousehold;
      const fullAccountNumber = '61109010140000071219812874';
      const createResponse = await page.request.post(`${apiUrl}/households/${householdIdentifier}/accounts`, {
        data: { name: 'Konto z numerem', type: 'CURRENT', openingBalance: '0.00', accountNumberMask: `PL${fullAccountNumber}` },
      });
      expect(createResponse.ok()).toBe(true);

      await page.goto(importPath);

      await expect(page.getByRole('radio', { name: /Konto z numerem/ })).toBeVisible();
      await expect(page.getByText('•••• 2874')).toBeVisible();
      await expect(page.locator('body')).not.toContainText(fullAccountNumber);
    });

    householdTest('lists the recent imports with the account name and the counts', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.goto(importPath);

      await expect(page.getByRole('heading', { name: 'Ostatnie importy' })).toBeVisible();
      await expect(page.getByText(/październik 2026 · Konto wspólne •••• 4417/)).toBeVisible();
      await expect(page.getByText(/dodano 44 · pominięto 2/)).toBeVisible();
    });

    householdTest('rejects a file over 5 MiB in the browser and sends no request', async ({ authenticatedHouseholdOwnerPage: page }) => {
      const requestBodies = await mockPreview(page, [(route) => respondWithJson(route, 200, statementPreviewBuilder([]).build())]);
      await page.goto(importPath);

      await chooseStatementFile(page, {
        name: 'duzy.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
      });

      const alert = problemBanner(page);
      await expect(alert).toContainText('Nie można użyć tego pliku');
      await expect(alert).toContainText('Plik duzy.pdf ma 5,0 MB. Limit to 5 MB.');
      await expect(page.getByRole('button', { name: 'Wybierz inny plik' })).toBeFocused();
      await expect(page.getByRole('button', { name: 'Pokaż podgląd' })).toBeDisabled();
      expect(requestBodies).toHaveLength(0);
    });

    householdTest('rejects a file that is neither PDF nor CSV in the browser', async ({ authenticatedHouseholdOwnerPage: page }) => {
      const requestBodies = await mockPreview(page, [(route) => respondWithJson(route, 200, statementPreviewBuilder([]).build())]);
      await page.goto(importPath);

      await chooseStatementFile(page, { name: 'arkusz.xlsx', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x') });

      await expect(problemBanner(page)).toContainText('Plik arkusz.xlsx nie jest plikiem PDF ani CSV.');
      expect(requestBodies).toHaveLength(0);
    });

    householdTest('shows the no text layer banner and opens the chooser from "Zamień plik"', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await mockPreview(page, [(route) => respondWithError(route, 400, 'PDF_NO_TEXT')]);
      await page.goto(importPath);
      await chooseStatementFile(page, pdfFile);

      await page.getByRole('button', { name: 'Pokaż podgląd' }).click();

      const alert = problemBanner(page);
      await expect(alert).toContainText('Ten PDF nie ma warstwy tekstowej');
      await expect(alert).toContainText('Nic nie zostało zapisane.');
      const fileChooserPromise = page.waitForEvent('filechooser');
      await alert.getByRole('button', { name: 'Zamień plik' }).click();
      await fileChooserPromise;
    });

    householdTest('blocks the import after a balance mismatch until another file is chosen', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await mockPreview(page, [(route) => respondWithError(route, 400, 'PDF_BALANCE_MISMATCH')]);
      await page.goto(importPath);
      await chooseStatementFile(page, pdfFile);

      await page.getByRole('button', { name: 'Pokaż podgląd' }).click();

      await expect(problemBanner(page)).toContainText('Salda na tym wyciągu się nie zgadzają');
      await expect(page.getByRole('button', { name: 'Pokaż podgląd' })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Użyj CSV' })).toBeVisible();
    });

    householdTest('asks for the missing payee column and sends it in the second request', async ({ authenticatedHouseholdOwnerPage: page }) => {
      const partialHeaders = statementHeadersBuilder().suggestedMapping({ date: 0, amount: 1 }).build();
      const requestBodies = await mockPreview(page, [
        (route) => respondWithJson(route, 200, partialHeaders),
        (route) => respondWithJson(route, 200, statementPreviewBuilder(sixStatusRows()).build()),
      ]);
      await page.goto(importPath);
      await chooseStatementFile(page, csvFile());

      await page.getByRole('button', { name: 'Pokaż podgląd' }).click();

      await expect(page.getByText('Nie wszystkie kolumny udało się dopasować automatycznie')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Pokaż podgląd' })).toBeDisabled();
      await page.getByRole('combobox', { name: /^Kontrahent/ }).selectOption('2');
      await page.getByRole('button', { name: 'Pokaż podgląd' }).click();

      await expect(page.getByRole('heading', { name: 'Przegląd' })).toBeVisible();
      expect(requestBodies).toHaveLength(2);
      expect(requestBodies[0]).not.toContain('name="payee"');
      expect(requestBodies[1]).toMatch(/name="payee"\r\n\r\n2\r\n/);
      expect(requestBodies[1]).toMatch(/name="date"\r\n\r\n0\r\n/);
    });

    householdTest('goes straight to the review when the suggested mapping is complete', async ({ authenticatedHouseholdOwnerPage: page }) => {
      const requestBodies = await mockPreview(page, [
        (route) => respondWithJson(route, 200, statementHeadersBuilder().build()),
        (route) => respondWithJson(route, 200, statementPreviewBuilder(sixStatusRows()).build()),
      ]);
      await page.goto(importPath);
      await chooseStatementFile(page, csvFile());

      await page.getByRole('button', { name: 'Pokaż podgląd' }).click();

      await expect(page.getByRole('heading', { name: 'Przegląd' })).toBeFocused();
      expect(requestBodies).toHaveLength(2);
      expect(requestBodies[1]).toMatch(/name="separator"\r\n\r\n;\r\n/);
      expect(requestBodies[1]).toMatch(/name="payee"\r\n\r\n2\r\n/);
    });

    householdTest('cancels a slow reading and keeps the file', async ({ authenticatedHouseholdOwnerPage: page }) => {
      let releaseResponse: () => void = () => undefined;
      const responseGate = new Promise<void>((resolveGate) => {
        releaseResponse = resolveGate;
      });
      await mockPreview(page, [
        async (route) => {
          await responseGate;
          await respondWithJson(route, 200, statementPreviewBuilder(sixStatusRows()).build()).catch(() => undefined);
        },
      ]);
      await page.goto(importPath);
      await chooseStatementFile(page, pdfFile);
      await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
      await expect(page.getByRole('heading', { name: 'Odczytujemy wyciąg…' })).toBeVisible();

      await page.getByRole('button', { name: 'Przerwij odczyt' }).click();
      releaseResponse();

      await expect(page.getByText('wyciag.pdf')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Pokaż podgląd' })).toBeEnabled();
      await expect(page.getByRole('heading', { name: 'Przegląd' })).toHaveCount(0);
    });
  });

  householdTest.describe('step 2: review', () => {
    householdTest('ticks rows by status, filters them and confirms the picked categories', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.goto(importPath);
      await reachReview(page, sixStatusRows(), { openingBalance: '3120.00', closingBalance: '4210.55' });
      const confirmBodies = await mockConfirm(page, [(route) => respondWithJson(route, 201, statementReceiptBuilder().build())]);

      for (const payee of ['Biedronka', 'Lidl', 'Orlen', 'Czynsz']) {
        await expect(page.getByRole('checkbox', { name: new RegExp(`: ${payee}$`) })).toBeChecked();
      }
      await expect(page.getByRole('checkbox', { name: /: Allegro$/ })).not.toBeChecked();
      await expect(page.getByRole('checkbox', { name: /: Uszkodzony wiersz$/ })).toHaveCount(0);
      await expect(page.getByText('Salda się zgadzają: otwarcie 3 120,00 zł + obroty 1 090,55 zł = zamknięcie 4 210,55 zł')).toBeVisible();

      await page.getByRole('button', { name: /^Już w rejestrze \(1\)/ }).click();
      await expect(page.getByRole('cell', { name: 'Allegro', exact: true })).toBeVisible();
      await expect(page.getByRole('cell', { name: 'Biedronka', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: /^Wymaga kategorii \(1\)/ }).click();
      await expect(page.getByRole('cell', { name: 'Biedronka', exact: true })).toBeVisible();
      await page.getByRole('button', { name: /^Wszystkie \(6\)/ }).click();

      await page.getByRole('button', { name: 'Wybierz kategorię dla: Biedronka' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Groceries', exact: true }).click();
      await page.getByRole('checkbox', { name: /: Orlen$/ }).uncheck();
      await expect(page.getByText('1 płatność odznaczono – nie zostaną zaimportowane.')).toBeVisible();
      await page.getByRole('button', { name: 'Importuj 3 płatności' }).click();

      await expect(page.getByRole('heading', { name: 'Dodano 4 płatności' })).toBeFocused();
      expect(confirmBodies).toEqual([
        { importId, selection: [0, 1, 3], assignments: [{ index: 0, categoryId: groceriesCategoryId }] },
      ]);
    });

    householdTest('shows a commitment category as a chip and a picker only when it has none', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.goto(importPath);
      await reachReview(page, [
        statementPreviewRowBuilder(0).payee('Netflix').status('MATCHES_COMMITMENT').matchedCommitmentName('Netflix').matchedCategoryId(housingCategoryId).build(),
        statementPreviewRowBuilder(1).payee('Siłownia').status('MATCHES_COMMITMENT').matchedCommitmentName('Siłownia').build(),
      ]);

      await expect(page.getByRole('table').getByText('Zobowiązanie: Netflix')).toBeVisible();
      await expect(page.getByRole('row', { name: /Netflix/ }).getByText('Housing')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Wybierz kategorię dla: Netflix' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Wybierz kategorię dla: Siłownia' })).toBeVisible();
    });

    householdTest('shows nothing to import when everything is already in the ledger', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.goto(importPath);
      await reachReview(page, [
        statementPreviewRowBuilder(0).status('ALREADY_IN_LEDGER').build(),
        statementPreviewRowBuilder(1).status('ALREADY_IN_LEDGER').build(),
      ]);

      await expect(page.getByRole('button', { name: 'Wszystkie (2)' })).toBeVisible();
      await page.getByRole('button', { name: /^Nowe \(0\)/ }).click();
      await expect(page.getByText('Wszystko z tego pliku jest już w rejestrze')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Nic do zaimportowania' })).toBeDisabled();
      await expect(page.getByText('Nie ma czego importować.')).toBeVisible();
    });

    for (const code of ['NEW_DUPLICATES', 'COMMITMENT_MATCH_STALE']) {
      householdTest(`blocks the import after ${code} and keeps the account on "Wróć do kroku 1"`, async ({ authenticatedHouseholdOwnerPage: page }) => {
        await page.goto(importPath);
        await page.getByRole('radio', { name: /Oszczędności własne/ }).check();
        await reachReview(page, sixStatusRows());
        await mockConfirm(page, [(route) => respondWithError(route, 409, code)]);

        await page.getByRole('button', { name: 'Importuj 4 płatności' }).click();

        const alert = problemBanner(page);
        await expect(alert).toBeVisible();
        await expect(page.locator(':focus')).toContainText(await alert.getByRole('paragraph').first().innerText());
        await expect(page.getByRole('button', { name: 'Importuj 4 płatności' })).toBeDisabled();
        await alert.getByRole('button', { name: 'Wróć do kroku 1' }).click();

        await expect(page.getByRole('radio', { name: /Oszczędności własne/ })).toBeChecked();
        await expect(page.getByText('wyciag.pdf')).toBeVisible();
      });
    }

    householdTest('sends the same confirm request again after IMPORT_TIMEOUT', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.goto(importPath);
      await reachReview(page, sixStatusRows());
      const confirmBodies = await mockConfirm(page, [
        (route) => respondWithError(route, 503, 'IMPORT_TIMEOUT'),
        (route) => respondWithJson(route, 201, statementReceiptBuilder().build()),
      ]);

      await page.getByRole('button', { name: 'Importuj 4 płatności' }).click();
      await expect(problemBanner(page)).toContainText('Zapis trwał zbyt długo');
      await problemBanner(page).getByRole('button', { name: 'Spróbuj ponownie' }).click();

      await expect(page.getByRole('heading', { name: 'Dodano 4 płatności' })).toBeVisible();
      expect(confirmBodies).toHaveLength(2);
      expect(confirmBodies[1]).toEqual(confirmBodies[0]);
    });
  });

  householdTest.describe('step 3: done', () => {
    householdTest('offers "Przypisz kategorie" with the batch filter when payments are uncategorised', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.goto(importPath);
      await reachReview(page, sixStatusRows());
      await mockConfirm(page, [(route) => respondWithJson(route, 201, statementReceiptBuilder().build())]);

      await page.getByRole('button', { name: 'Importuj 4 płatności' }).click();

      await expect(page.getByRole('heading', { name: 'Dodano 4 płatności' })).toBeFocused();
      await expect(page.getByText('W tym 1 połączono z zaplanowanymi zobowiązaniami.')).toBeVisible();
      await expect(page.getByText('Pominięto 2 pozycje (odznaczone lub już w rejestrze).')).toBeVisible();
      await expect(page.getByText('Zaimportowano z pliku wyciag.pdf na rachunek Konto wspólne.')).toBeVisible();
      const categoriseLink = page.getByRole('link', { name: 'Przypisz kategorie' });
      await expect(categoriseLink).toHaveAttribute(
        'href',
        `/household/ledger?accountId=${sharedAccountId}&importBatchId=${importBatchId}&uncategorized=true`,
      );
      await categoriseLink.click();
      await expect(page).toHaveURL(new RegExp(`/household/ledger\\?accountId=${sharedAccountId}&importBatchId=${importBatchId}&uncategorized=true`));
      await expect(page.getByText('Pokazujesz płatności z importu, które nie mają kategorii.')).toBeVisible();
    });

    householdTest('hides "Przypisz kategorie" when every payment has a category', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.goto(importPath);
      await reachReview(page, sixStatusRows());
      await mockConfirm(page, [
        (route) => respondWithJson(route, 201, statementReceiptBuilder().uncategorizedCount(0).linkedCount(0).skippedCount(0).build()),
      ]);

      await page.getByRole('button', { name: 'Importuj 4 płatności' }).click();

      await expect(page.getByRole('heading', { name: 'Dodano 3 płatności' })).toBeVisible();
      await expect(page.getByText('Każda płatność ma kategorię, więc budżet jest już aktualny.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Przypisz kategorie' })).toHaveCount(0);
      await expect(page.getByText(/połączono z zaplanowanymi/)).toHaveCount(0);
    });
  });

  householdTest.describe('phone', () => {
    householdTest.use({ viewport: { width: 390, height: 844 } });

    householdTest('shows the phone list with large tap targets and no horizontal scroll', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.goto(importPath);
      await expect(page.getByText('Krok 1 z 3 · Rachunek i plik')).toBeVisible();
      await reachReview(page, sixStatusRows());

      await expect(page.getByRole('region', { name: 'Wymaga kategorii' })).toBeVisible();
      await expect(page.getByRole('table')).toBeHidden();
      for (const row of sixStatusRows().filter((previewRow) => previewRow.status !== 'INVALID')) {
        const checkbox = page.getByRole('checkbox', { name: `Zaznacz pozycję ${row.index + 1}: ${row.payee}` });
        const tapTarget = await checkbox.locator('xpath=ancestor::label').boundingBox();
        expect(tapTarget?.width).toBeGreaterThanOrEqual(44);
        expect(tapTarget?.height).toBeGreaterThanOrEqual(44);
      }
      const documentWidths = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(documentWidths.scrollWidth).toBeLessThanOrEqual(documentWidths.clientWidth);
    });
  });

  householdTest.describe('dark theme', () => {
    householdTest('renders the review with named controls', async ({ authenticatedHouseholdOwnerPage: page }) => {
      await page.addInitScript(() => localStorage.setItem('ksiegowy-theme', 'dark'));
      await page.goto(importPath);
      await reachReview(page, sixStatusRows(), { openingBalance: '3120.00', closingBalance: '4210.55' });

      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(page.getByRole('group', { name: 'Status' })).toBeVisible();
      await expect(page.getByRole('checkbox', { name: 'Zaznacz pozycję 1: Biedronka' })).toBeChecked();
      await expect(page.getByRole('button', { name: 'Wybierz kategorię dla: Biedronka' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Importuj 4 płatności' })).toBeEnabled();
    });
  });
});

test.describe('statement import with the real API', () => {
  test.skip(!isRealApiRun, 'Requires the real API, PostgreSQL and Poppler (STATEMENT_IMPORT_E2E=true)');

  const signToken = (claims: Record<string, unknown>, secret: string) => {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
      sub: 'statement-import-browser-user',
      email: 'statement-import-browser@example.test',
      name: 'Statement Import',
      companies: [],
      ...claims,
    })}`;
    return `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`;
  };

  test.beforeEach(async ({ page }) => {
    const token = signToken({ exp: Math.floor(Date.now() / 1000) + 300 }, 'statement-import-browser-signing-secret');
    const headers = { Authorization: `Bearer ${token}` };
    const householdResponse = await page.request.post(`${apiUrl}/households`, { headers, data: { name: 'Dom testowy importu' } });
    expect(householdResponse.status(), await householdResponse.text()).toBe(201);
    const household = await householdResponse.json();
    const accountResponse = await page.request.post(`${apiUrl}/households/${household.id}/accounts`, {
      headers,
      // Equals the opening balance of text-statement.pdf, so its import ends on the statement's closing balance.
      data: { name: 'Rachunek do importu', type: 'CURRENT', openingBalance: '100.00' },
    });
    expect(accountResponse.status(), await accountResponse.text()).toBe(201);
    await page.context().addCookies([
      { name: 'auth_token', value: token, domain: 'localhost', path: '/' },
      { name: 'active_household', value: household.id, domain: 'localhost', path: '/' },
      { name: 'active_mode', value: 'personal', domain: 'localhost', path: '/' },
    ]);
    await page.goto(importPath);
  });

  test('auto-maps a CSV, locks the invalid row, confirms with an equal replay and opens the filtered ledger', async ({ page }) => {
    await chooseStatementFile(page, {
      name: 'statement.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Data;Kwota;Kontrahent;Waluta\n2026-11-01;-12,50;Test Market;PLN\n2026-11-02;;Invalid Market;PLN'),
    });
    await page.getByRole('button', { name: 'Pokaż podgląd' }).click();

    await expect(page.getByRole('heading', { name: 'Przegląd' })).toBeVisible();
    await expect(page.getByText('statement.csv ·', { exact: false })).toContainText('kolumny dopasowane po nazwie');
    await expect(page.getByRole('checkbox', { name: /: Test Market$/ })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: /: Invalid Market$/ })).toHaveCount(0);
    const confirmationResponse = page.waitForResponse((response) => response.url().endsWith('/statement-imports/confirm'));
    await page.getByRole('button', { name: 'Importuj 1 płatność' }).click();
    const confirmation = await confirmationResponse;
    expect(confirmation.ok(), await confirmation.text()).toBe(true);
    const selection = confirmation.request().postDataJSON();
    const receipt = await confirmation.json();
    const retries = await Promise.all(
      Array.from({ length: 2 }, () => page.request.post(confirmation.url(), { headers: { Origin: 'http://localhost:3200' }, data: selection })),
    );
    for (const retry of retries) {
      expect(retry.ok(), await retry.text()).toBe(true);
      expect(await retry.json()).toEqual(receipt);
    }

    await expect(page.getByRole('heading', { name: 'Dodano 1 płatność' })).toBeVisible();
    await page.getByRole('link', { name: 'Przypisz kategorie' }).click();
    await expect(page).toHaveURL(/uncategorized=true/);
    await expect(page).toHaveURL(new RegExp(`importBatchId=${receipt.importBatchId}`));
    await expect(page.getByRole('link', { name: 'Test Market', exact: true })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Invalid Market', exact: true })).toHaveCount(0);
  });

  test('imports a text PDF through to step 3 with the balance reconciliation', async ({ page }) => {
    await chooseStatementFile(page, resolve('tests/fixtures/statements/text-statement.pdf'));
    await page.getByRole('button', { name: 'Pokaż podgląd' }).click();

    await expect(page.getByRole('heading', { name: 'Przegląd' })).toBeVisible();
    await expect(page.getByText(/Salda się zgadzają/)).toBeVisible();
    await page.getByRole('button', { name: 'Importuj 2 płatności' }).click();

    await expect(page.getByRole('heading', { name: 'Dodano 2 płatności' })).toBeVisible();
    await expect(page.getByText('Saldo rachunku Rachunek do importu wynosi teraz 107,50 zł.')).toBeVisible();
    await expect(page.getByText('Zgadza się z wyciągiem')).toBeVisible();
  });

  test('renews an expired access token through the web refresh route against the origin-guarded API', async ({ page }) => {
    const now = Math.floor(Date.now() / 1000);
    const expiredAccessToken = signToken({ exp: now - 60 }, 'statement-import-browser-signing-secret');
    await page.context().addCookies([
      { name: 'auth_token', value: expiredAccessToken, domain: 'localhost', path: '/' },
      { name: 'refresh_token', value: signToken({ tokenType: 'refresh', exp: now + 300 }, 'statement-import-browser-refresh-secret'), domain: 'localhost', path: '/' },
    ]);
    const refreshResponse = page.waitForResponse((response) => response.url().includes('/api/session/refresh'));

    await page.goto(importPath);

    expect((await refreshResponse).headers()['location']).toBe('http://localhost:3200/household');
    await expect(page).toHaveURL('/household');
    const accessCookie = (await page.context().cookies()).find((cookie) => cookie.name === 'auth_token');
    expect(accessCookie?.value).toBeTruthy();
    expect(accessCookie?.value).not.toBe(expiredAccessToken);
    await page.goto(importPath);
    await expect(page.getByRole('radio', { name: /Rachunek do importu/ })).toBeVisible();
  });

  test('lists the confirmed import after a reload', async ({ page }) => {
    await chooseStatementFile(page, resolve('tests/fixtures/statements/text-statement.pdf'));
    await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
    await page.getByRole('button', { name: 'Importuj 2 płatności' }).click();
    await expect(page.getByRole('heading', { name: 'Dodano 2 płatności' })).toBeVisible();

    await page.goto(importPath);

    await expect(page.getByText(/dodano 2 · pominięto 0/)).toBeVisible();
  });
});
