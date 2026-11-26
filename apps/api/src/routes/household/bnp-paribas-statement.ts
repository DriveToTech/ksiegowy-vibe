import { maximumStatementRows, StatementImportError, type StatementSourceRow } from '@ksiegowy/household-service';

const bookingHeader = /^\s*Data +Kwota +Saldo\s*$/;
const detailsHeader = /^\s*Data waluty +Rodzaj oraz szczegóły operacji\s*$/;
const operationHeader = /^\s*księgowania +operacji +po operacji\s*$/;
const bankFooter = /^BNP Paribas Bank Polska (?:Spółka Akcyjna|S\.A\.)/;
const summaryStart = /^Obciążenia {2,}/;
const transactionDate = /^\d{2}\.\d{2}\.\d{4}$/;
const amountPattern = /^[+-]?(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+),\d{2}$/;
const minorUnits = (amount: string) => BigInt(amount.replace(/[ ,\u00a0\u202f]/g, ''));

export function parseBnpParibasStatement(pages: string[]): { rows: StatementSourceRow[]; currency: string; openingBalance: string; closingBalance: string } | undefined {
  if (!pages.some((page) => page.split(/\r?\n/).some((line) => detailsHeader.test(line)))) return;
  const rows: StatementSourceRow[] = [];
  const currencies = new Set<string>();
  let expectedBalance: bigint | undefined;
  let positiveTotal = 0n;
  let negativeTotal = 0n;
  let openingBalance: bigint | undefined;
  let closingBalance: bigint | undefined;
  const summary = new Map<string, bigint>();

  for (const [pageIndex, page] of pages.entries()) {
    const lines = page.split(/\r?\n/);
    for (const line of lines) {
      const currency = line.match(/^\s*Waluta rachunku\s+([A-Z]{3})\s*$/)?.[1];
      if (currency) currencies.add(currency);
    }
    const pageNumber = lines.filter((line) => /^\s*Strona \d+ z \d+\s*$/.test(line)).at(-1)?.trim();
    if (pageNumber !== `Strona ${pageIndex + 1} z ${pages.length}`) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');

    const headerIndex = lines.findIndex((line) => detailsHeader.test(line));
    const summaryIndex = lines.findIndex((line) => summaryStart.test(line.trim()));
    if (summary.size > 0) {
      const containsTable = headerIndex >= 0 || summaryIndex >= 0 || lines.some((line) => transactionDate.test(line.trim().split(/ {2,}/)[0]!));
      if (containsTable || !lines.some((line) => bankFooter.test(line.trim()))) {
        throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
      }
      continue;
    }
    if (summaryIndex >= 0) {
      for (const line of lines.slice(summaryIndex)) {
        const fields = line.trim().split(/ {2,}/);
        const [label, amount] = fields;
        if (label && transactionDate.test(label)) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
        if (!label || !['Saldo księgowe otwarcia', 'Saldo księgowe zamknięcia', 'Obciążenia', 'Uznania'].includes(label)) continue;
        if (summary.has(label) || fields.length !== 2 || !amount || !amountPattern.test(amount)) {
          throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
        }
        summary.set(label, minorUnits(amount));
      }
      openingBalance = summary.get('Saldo księgowe otwarcia');
      closingBalance = summary.get('Saldo księgowe zamknięcia');
      if (openingBalance === undefined || closingBalance === undefined || summary.size !== 4) {
        throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
      }
      if (headerIndex < 0) continue;
    }
    if (headerIndex < 1 || !bookingHeader.test(lines[headerIndex - 1]!) || !operationHeader.test(lines[headerIndex + 1] ?? '')) {
      throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
    }

    let previousRow: StatementSourceRow | undefined;
    let descriptionColumn = 0;
    const lastTableLine = summaryIndex >= 0 ? summaryIndex : lines.length;
    let foundFooter = summaryIndex >= 0;
    for (const rawLine of lines.slice(headerIndex + 2, lastTableLine)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (bankFooter.test(line)) {
        foundFooter = true;
        break;
      }
      const fields = line.split(/ {2,}/);
      const [date, valueDate, operation, amount, balance] = fields;
      if (date && transactionDate.test(date)) {
        if (fields.length !== 5 || !valueDate || !transactionDate.test(valueDate) || !operation
          || !amount || !amountPattern.test(amount) || !balance || !amountPattern.test(balance)) {
          throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
        }
        const signedAmount = minorUnits(amount);
        const nextBalance = minorUnits(balance);
        if (expectedBalance !== undefined && expectedBalance + signedAmount !== nextBalance) {
          throw new StatementImportError('PDF_BALANCE_MISMATCH');
        }
        expectedBalance = nextBalance;
        if (signedAmount < 0n) negativeTotal += signedAmount;
        else positiveTotal += signedAmount;
        descriptionColumn = rawLine.indexOf(operation);
        previousRow = { date, amount, payee: operation, bankDescription: null };
        rows.push(previousRow);
        if (rows.length > maximumStatementRows) throw new StatementImportError('STATEMENT_ROW_COUNT');
        continue;
      }
      if (!previousRow || rawLine.search(/\S/) < descriptionColumn - 1) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
      previousRow.bankDescription = previousRow.bankDescription ? `${previousRow.bankDescription} ${line}` : line;
    }
    if (!previousRow || !foundFooter) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
  }

  if (openingBalance === undefined || closingBalance === undefined || !rows.length) {
    throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
  }
  if (summary.get('Obciążenia') !== negativeTotal || summary.get('Uznania') !== positiveTotal
    || openingBalance + positiveTotal + negativeTotal !== closingBalance || expectedBalance !== closingBalance) {
    throw new StatementImportError('PDF_BALANCE_MISMATCH');
  }
  if (currencies.size > 1) throw new StatementImportError('CURRENCY_MISMATCH');
  const [currency] = currencies;
  if (!currency) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
  return {
    rows,
    currency,
    openingBalance: (Number(openingBalance) / 100).toFixed(2),
    closingBalance: (Number(closingBalance) / 100).toFixed(2),
  };
}
