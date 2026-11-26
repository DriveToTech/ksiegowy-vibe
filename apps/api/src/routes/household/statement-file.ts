import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { maximumStatementRows, parseCsvStatement, StatementImportError, type StatementSourceRow } from '@ksiegowy/household-service';

import { parseBnpParibasStatement } from './bnp-paribas-statement.js';

const runPoppler = promisify(execFile);
const maximumPages = 25;
let runningExtractions = 0;

export function readStatementCsv(file: Buffer, separator: string) {
  if (separator !== ',' && separator !== ';') throw new StatementImportError('INVALID_CSV');
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(file);
    if (content.includes('\u0000')) throw new Error('Invalid text');
    const [headers, ...rows] = parseCsvStatement(content, separator, maximumStatementRows + 1);
    if (!headers?.some((header) => header.trim()) || headers.length > 100) throw new Error('Invalid headers');
    return { headers, rows };
  } catch (error) {
    if (error instanceof RangeError) throw new StatementImportError('STATEMENT_ROW_COUNT');
    throw new StatementImportError('INVALID_CSV');
  }
}

const recognizedColumnHeaders = {
  date: ['data', 'data operacji', 'data księgowania', 'date'],
  amount: ['kwota', 'amount'],
  payee: ['kontrahent', 'odbiorca', 'payee'],
  description: ['opis', 'tytuł', 'description'],
  currency: ['waluta', 'currency'],
} as const;

export function suggestStatementColumnMapping(headers: string[]) {
  const mapping: Partial<Record<keyof typeof recognizedColumnHeaders, number>> = {};
  for (const field of Object.keys(recognizedColumnHeaders) as (keyof typeof recognizedColumnHeaders)[]) {
    const index = headers.findIndex((header) => (recognizedColumnHeaders[field] as readonly string[]).includes(header.trim().toLowerCase()));
    if (index >= 0) mapping[field] = index;
  }
  return mapping;
}

export function parseStatementPdfLayout(content: string): { rows: StatementSourceRow[]; currency: string; openingBalance?: string; closingBalance?: string } {
  if (!content.trim()) throw new StatementImportError('PDF_NO_TEXT');
  const pages = content.split('\f');
  if (!pages.at(-1)?.trim()) pages.pop();
  const bnpStatement = parseBnpParibasStatement(pages);
  if (bnpStatement) return bnpStatement;
  const currencies = new Set([...content.matchAll(/^(?:[ \t]*)(?:Waluta(?: rachunku)?|Currency)[ \t]*:[ \t]*([A-Z]{3})[ \t]*$/gm)].map((match) => match[1]!));
  const [currency] = currencies;
  if (currencies.size > 1) throw new StatementImportError('CURRENCY_MISMATCH');
  const header = /^(?:Data(?: operacji| księgowania)?|Date)\s{2,}(?:Kontrahent|Odbiorca|Payee)(?:\s{2,}(?:Opis|Description))?\s{2,}(?:Kwota|Amount)(?:\s{2,}(?:Saldo|Balance))?$/i;
  const rows: StatementSourceRow[] = [];
  let openingBalance: bigint | undefined;
  let closingBalance: bigint | undefined;
  let total = 0n;
  const moneyPattern = /^[+-]?\d[\d \u00a0\u202f]*[,.]\d{2}$/;
  const minorUnits = (value: string) => BigInt(value.replace(/[ ,.\u00a0\u202f]/g, ''));
  for (const page of pages) {
    if (!page.trim()) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
    let insideTable = false;
    let recognizedPage = false;
    let descriptionStart = -1;
    let amountStart = -1;
    let hasBalance = false;
    let previousRow: StatementSourceRow | undefined;
    for (const rawLine of page.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (header.test(line)) {
        recognizedPage = true;
        insideTable = true;
        descriptionStart = rawLine.search(/(?:Opis|Description)/i);
        amountStart = rawLine.search(/(?:Kwota|Amount)/i);
        previousRow = undefined;
        hasBalance = /Saldo|Balance/i.test(line);
        continue;
      }
      const balance = line.match(/^(Saldo początkowe|Saldo końcowe|Opening balance|Closing balance)\s*:\s*(.+)$/i);
      if (balance && moneyPattern.test(balance[2]!)) {
        if (/początkowe|opening/i.test(balance[1]!)) {
          if (openingBalance !== undefined) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
          openingBalance = minorUnits(balance[2]!);
        } else {
          if (closingBalance !== undefined) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
          closingBalance = minorUnits(balance[2]!);
        }
        insideTable = false;
        continue;
      }
      if (/^(?:Strona|Page)\s+\d+\s*(?:(?:\/|z|of)\s*\d+)?$/i.test(line)) {
        insideTable = false;
        continue;
      }
      if (!insideTable) {
        if (/^(?:\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})\s/.test(line)) {
          throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
        }
        continue;
      }
      const firstCharacter = rawLine.search(/\S/);
      if (previousRow && descriptionStart >= 0 && firstCharacter >= descriptionStart
        && rawLine.trimEnd().length <= amountStart) {
        previousRow.bankDescription = [previousRow.bankDescription, line].filter(Boolean).join(' ');
        continue;
      }
      const hasDescription = descriptionStart >= 0;
      const fields = line.split(/ {2,}/);
      const [date, payee] = fields;
      const bankDescription = hasDescription ? fields[2] : null;
      const amount = fields[hasDescription ? 3 : 2];
      if (!date || !payee || !amount || !/^(?:\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})$/.test(date)
        || fields.length !== 3 + Number(hasDescription) + Number(hasBalance) || !moneyPattern.test(amount)
        || (hasBalance && !moneyPattern.test(fields[fields.length - 1]!))) {
        throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
      }
      total += minorUnits(amount);
      previousRow = { date, payee, amount, bankDescription: bankDescription ?? null };
      rows.push(previousRow);
      if (rows.length > maximumStatementRows) throw new StatementImportError('STATEMENT_ROW_COUNT');
    }
    if (!recognizedPage) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
  }
  if (openingBalance !== undefined && closingBalance !== undefined && openingBalance + total !== closingBalance) {
    throw new StatementImportError('PDF_BALANCE_MISMATCH');
  }
  if (!currency || !rows.length) throw new StatementImportError('PDF_UNSUPPORTED_LAYOUT');
  return {
    rows,
    currency,
    ...(openingBalance !== undefined && { openingBalance: (Number(openingBalance) / 100).toFixed(2) }),
    ...(closingBalance !== undefined && { closingBalance: (Number(closingBalance) / 100).toFixed(2) }),
  };
}

export async function readStatementPdf(file: Buffer) {
  if (!file.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new StatementImportError('INVALID_PDF');
  if (runningExtractions >= 2) throw new StatementImportError('PDF_BUSY', 503);
  runningExtractions++;
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), 'household-statement-'));
    const filePath = join(directory, 'statement.pdf');
    await writeFile(filePath, file, { mode: 0o600 });
    const options = { timeout: 8_000, maxBuffer: 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } };
    const metadata = await runPoppler('pdfinfo', [filePath], options);
    if (/^Encrypted:\s+yes/m.test(metadata.stdout)) throw new StatementImportError('PDF_ENCRYPTED');
    const pageCount = Number(metadata.stdout.match(/^Pages:\s+(\d+)/m)?.[1]);
    if (!Number.isInteger(pageCount) || pageCount < 1) throw new StatementImportError('INVALID_PDF');
    if (pageCount > maximumPages) throw new StatementImportError('PDF_PAGE_LIMIT');
    const { stdout } = await runPoppler('pdftotext', ['-layout', '-enc', 'UTF-8', filePath, '-'], options);
    return parseStatementPdfLayout(stdout);
  } catch (error) {
    if (error instanceof StatementImportError) throw error;
    const failure = error as NodeJS.ErrnoException & { stderr?: string; killed?: boolean };
    if (failure.code === 'ENOENT') throw new StatementImportError('PDF_UNAVAILABLE', 503);
    if (failure.stderr?.includes('Incorrect password')) throw new StatementImportError('PDF_ENCRYPTED');
    if (failure.killed || failure.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new StatementImportError('PDF_PROCESSING_LIMIT');
    throw new StatementImportError('INVALID_PDF');
  } finally {
    runningExtractions--;
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}
