
// ── CSV parsing ──────────────────────────────────────────────────────────────

/**
 * Hand-rolled CSV parser (no new dependency), mirroring the escaping shape of
 * apps/api/src/routes/reports.ts's csvField/csvRow helpers, but for reading:
 * handles quoted fields, embedded commas, embedded newlines, and "" as an
 * escaped quote.
 */
export const parseCsvStatement = (content: string, separator = ',', maximumRows = Infinity): string[][] => {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let insideQuotes = false;
  let closedQuotedField = false;

  const normalizedContent = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

  for (let index = 0; index < normalizedContent.length; index += 1) {
    const character = normalizedContent[index];

    if (insideQuotes) {
      if (character === '"' && normalizedContent[index + 1] === '"') {
        currentField += '"';
        index += 1;
      } else if (character === '"') {
        insideQuotes = false;
        closedQuotedField = true;
      } else {
        currentField += character;
      }
      continue;
    }

    if (closedQuotedField && character !== separator && character !== '\n') {
      throw new Error('Unexpected character after quoted field');
    }
    if (character === '"') {
      if (currentField.length > 0) throw new Error('Unexpected quote in unquoted field');
      insideQuotes = true;
    } else if (character === separator) {
      currentRow.push(currentField);
      currentField = '';
      closedQuotedField = false;
    } else if (character === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      if (rows.length > maximumRows) throw new RangeError('Statement row limit exceeded');
      closedQuotedField = false;
      currentRow = [];
      currentField = '';
    } else {
      currentField += character;
    }
  }

  if (insideQuotes) throw new Error('Unclosed quoted field');

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  if (rows.length > maximumRows) throw new RangeError('Statement row limit exceeded');
  return rows.filter((row) => !(row.length === 1 && row[0] === ''));
};
