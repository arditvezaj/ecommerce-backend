/**
 * Parses CSV text (RFC 4180 quoting, `,` or `;`, optional BOM) into rows
 * keyed by header, lower-cased without spaces, dashes or underscores.
 */
export function parseCsv(text: string): Array<Record<string, string>> {
  const input = text.replace(/^\uFEFF/, '');
  const firstLine = input.split(/\r?\n/, 1)[0] ?? '';
  const separator =
    firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    cell = '';
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') endRow();
    else if (char !== '\r') cell += char;
  }
  endRow();
  const headers = (rows.shift() ?? []).map((header) =>
    header.toLowerCase().replace(/[\s_-]+/g, ''),
  );
  return rows.map((values) =>
    Object.fromEntries(
      headers.map((header, index) => [header, (values[index] ?? '').trim()]),
    ),
  );
}
