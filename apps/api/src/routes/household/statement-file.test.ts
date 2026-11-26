import { describe, expect, it } from 'vitest';
import { parseStatementPdfLayout, readStatementCsv, suggestStatementColumnMapping } from './statement-file.js';

describe('parseStatementPdfLayout()', () => {
  const header = 'Date          Payee                 Description           Amount     Balance';
  const firstRow = '2026-11-01    Test Market           Groceries             -12.50      87.50';
  const secondRow = '2026-11-02    Test Publisher        Reimbursement          20.00     107.50';
  const content = [
    ['Currency: PLN', 'Opening balance: 100.00', header, firstRow, 'Page 1 of 2'].join('\n'),
    [header, secondRow, 'Closing balance: 107.50', 'Page 2 of 2'].join('\n'),
  ].join('\f');

  it('extracts both pages with signed transaction amounts and verifies totals', () => {
    expect(parseStatementPdfLayout(content)).toEqual({
      currency: 'PLN',
      openingBalance: '100.00',
      closingBalance: '107.50',
      rows: [
        { date: '2026-11-01', payee: 'Test Market', bankDescription: 'Groceries', amount: '-12.50' },
        { date: '2026-11-02', payee: 'Test Publisher', bankDescription: 'Reimbursement', amount: '20.00' },
      ],
    });
    expect(() => parseStatementPdfLayout(content.replace('Closing balance: 107.50', 'Closing balance: 100.00')))
      .toThrow('PDF_BALANCE_MISMATCH');
  });

  it('joins a continuation within the description column', () => {
    const wrapped = content.replace(firstRow, firstRow + '\n' + ' '.repeat(header.indexOf('Description')) + 'weekly shop');
    expect(parseStatementPdfLayout(wrapped).rows[0]?.bankDescription).toBe('Groceries weekly shop');
  });

  it('rejects a statement with an unrecognized page instead of importing a subset', () => {
    expect(() => parseStatementPdfLayout(content.replace(header + '\n' + secondRow, 'Unknown page')))
      .toThrow('PDF_UNSUPPORTED_LAYOUT');
  });
});

describe('readStatementCsv()', () => {
  it('reads semicolon-delimited UTF-8 with a BOM and quoted fields', () => {
    expect(readStatementCsv(Buffer.from('\uFEFFData;Kwota;Kontrahent\r\n2026-11-01;-12,50;"A; B"'), ';')).toEqual({
      headers: ['Data', 'Kwota', 'Kontrahent'],
      rows: [['2026-11-01', '-12,50', 'A; B']],
    });
  });
});

describe('suggestStatementColumnMapping()', () => {
  it('matches recognised headers by name, ignoring case and surrounding spaces', () => {
    expect(suggestStatementColumnMapping(['Data operacji', ' KWOTA', 'Kontrahent', 'Tytuł', 'Waluta'])).toEqual({
      date: 0, amount: 1, payee: 2, description: 3, currency: 4,
    });
  });

  it('returns only the recognised columns', () => {
    expect(suggestStatementColumnMapping(['Date', 'Something else', 'Amount'])).toEqual({ date: 0, amount: 2 });
  });
});

describe('parseStatementPdfLayout() for BNP Paribas', () => {
  const header = [
    'Data                                                             Kwota        Saldo',
    '              Data waluty     Rodzaj oraz szczegóły operacji',
    'księgowania                                                      operacji     po operacji',
  ];
  const footer = 'BNP Paribas Bank Polska Spółka Akcyjna';
  const statement = [
    [
      'Waluta rachunku   PLN',
      ...header,
      '02.11.2026    01.11.2026      Płatność kartą                     -12,50        87,50',
      '                              Sklep testowy',
      footer,
      'Strona 1 z 3',
    ].join('\n'),
    [
      ...header,
      '03.11.2026    03.11.2026      Przelew przychodzący                 20,00       107,50',
      footer,
      'Strona 2 z 3',
    ].join('\n'),
    [
      'Obciążenia                   -12,50',
      'Uznania                       20,00',
      'Saldo księgowe otwarcia      100,00',
      'Saldo księgowe zamknięcia    107,50',
      footer,
      'Strona 3 z 3',
    ].join('\n'),
  ].join('\f');

  it('uses booking dates and signed amounts, preserving multiline details and checking the summary', () => {
    expect(parseStatementPdfLayout(statement)).toEqual({
      currency: 'PLN',
      openingBalance: '100.00',
      closingBalance: '107.50',
      rows: [
        { date: '02.11.2026', payee: 'Płatność kartą', amount: '-12,50', bankDescription: 'Sklep testowy' },
        { date: '03.11.2026', payee: 'Przelew przychodzący', amount: '20,00', bankDescription: null },
      ],
    });
    expect(() => parseStatementPdfLayout(statement.replace('87,50', '87,51'))).toThrow('PDF_BALANCE_MISMATCH');
    expect(() => parseStatementPdfLayout(statement.replace('Strona 2 z 3', 'Strona 3 z 3'))).toThrow('PDF_UNSUPPORTED_LAYOUT');
  });

  it('reads a summary directly after the last transactions on the same page', () => {
    const inline = statement.replaceAll('z 3', 'z 2')
      .replace(`
${footer}
Strona 2 z 2\fObciążenia`, '\nObciążenia')
      .replace('Strona 3 z 2', 'Strona 2 z 2');
    expect(parseStatementPdfLayout(inline)).toEqual(parseStatementPdfLayout(statement));
    expect(() => parseStatementPdfLayout(inline.replace('Obciążenia                   -12,50', 'Obciążenia                   -10,50')))
      .toThrow('PDF_BALANCE_MISMATCH');
  });

  it('accepts a numbered page of bank notices after the summary, but rejects transactions after it', () => {
    const notices = `${statement.replaceAll('z 3', 'z 4')}\fInformacja bankowa\n${footer}\nStrona 4 z 4`;
    expect(parseStatementPdfLayout(notices)).toEqual(parseStatementPdfLayout(statement));
    expect(() => parseStatementPdfLayout(notices.replace('Informacja bankowa', '04.11.2026    04.11.2026    Opłata    -1,00    106,50')))
      .toThrow('PDF_UNSUPPORTED_LAYOUT');
  });
});
