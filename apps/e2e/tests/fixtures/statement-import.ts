import { Builder } from 'builder-pattern';
import { expect, type Locator, type Page, type Route } from '@playwright/test';

export const apiUrl = 'http://localhost:3199';
export const importPath = '/household/ledger/import';
export const sharedAccountId = 'test-household-account-shared-id';
export const groceriesCategoryId = 'test-household-id-category-groceries';
export const transportCategoryId = 'test-household-id-category-transport';
export const housingCategoryId = 'test-household-id-category-housing';
export const importId = '6f1c2d3e-0000-4000-8000-000000000001';
export const importBatchId = '6f1c2d3e-0000-4000-8000-000000000002';

export interface PreviewRowBody {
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

export interface PreviewBody {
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

export const statementPreviewRowBuilder = (index: number) =>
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

export const statementPreviewBuilder = (rows: PreviewRowBody[]) =>
  Builder<PreviewBody>()
    .importId(importId)
    .currency('PLN')
    .accountBalance('4210.55')
    .reconciliation(null)
    .rows(rows);

export const statementHeadersBuilder = () =>
  Builder<HeadersBody>().headers(['Data', 'Kwota', 'Kontrahent', 'Opis']).suggestedMapping({ date: 0, amount: 1, payee: 2, description: 3 });

export const statementReceiptBuilder = () =>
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
export function sixStatusRows(): PreviewRowBody[] {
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

export function respondWithJson(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: 'application/json', headers: corsHeaders, body: JSON.stringify(body) });
}

export function respondWithError(route: Route, status: number, code: string) {
  return respondWithJson(route, status, { statusCode: status, code, error: 'Error', message: code });
}

/** Answers every preview call with the next response of the list (the last one repeats) and records the request bodies. */
export async function mockPreview(page: Page, responses: Array<(route: Route) => Promise<void>>) {
  const requestBodies: string[] = [];
  await page.route('**/statement-imports/preview', async (route) => {
    requestBodies.push(route.request().postData() ?? '');
    await responses[Math.min(requestBodies.length - 1, responses.length - 1)](route);
  });
  return requestBodies;
}

export async function mockConfirm(page: Page, responses: Array<(route: Route) => Promise<void>>) {
  const requestBodies: unknown[] = [];
  await page.route('**/statement-imports/confirm', async (route) => {
    requestBodies.push(route.request().postDataJSON());
    await responses[Math.min(requestBodies.length - 1, responses.length - 1)](route);
  });
  return requestBodies;
}

/** The problem banner. Next.js adds its own empty `role="alert"` route announcer, which getByRole would also match. */
export const problemBanner = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)');

export const csvFile = (content = 'Data;Kwota;Kontrahent;Opis\n2026-11-03;-84,20;Biedronka;Zakupy') => ({
  name: 'listopad.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(content),
});

export const pdfFile = { name: 'wyciag.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 placeholder') };

/**
 * Unlike a click, `setInputFiles` has nothing visible to wait for: before hydration the `change` event is lost.
 * React attaches its props to the element while hydrating it, so their presence means the handler is wired.
 */
export async function chooseStatementFile(page: Page, file: Parameters<Locator['setInputFiles']>[0]) {
  const fileInput = page.locator('input[type="file"]');
  await expect.poll(() => fileInput.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps$')))).toBe(true);
  await fileInput.setInputFiles(file);
}

/** Drops a file and moves to the review step with the given rows. */
export async function reachReview(page: Page, rows: PreviewRowBody[], reconciliation: PreviewBody['reconciliation'] = null) {
  await mockPreview(page, [(route) => respondWithJson(route, 200, statementPreviewBuilder(rows).reconciliation(reconciliation).build())]);
  await chooseStatementFile(page, pdfFile);
  await expect(page.getByRole('button', { name: 'Pokaż podgląd' })).toBeFocused();
  await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByRole('heading', { name: 'Przegląd' })).toBeFocused();
}
