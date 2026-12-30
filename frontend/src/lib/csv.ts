/** Text that a spreadsheet would run as a formula gets a ' in front. Plain numbers stay numbers. */
function cell(value: unknown): string {
  let text = String(value ?? '');
  const isNumber = /^-?\d+(\.\d+)?$/.test(text);
  if (/^[=+\-@\t\r]/.test(text) && !isNumber) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The first character tells Excel that the file is UTF-8, so Hindi names stay readable. */
export function buildCsv(rows: Record<string, unknown>[]): string {
  const headings = Object.keys(rows[0] ?? {});
  const lines = [headings, ...rows.map((row) => headings.map((h) => row[h]))];
  return '\ufeff' + lines.map((line) => line.map(cell).join(',')).join('\r\n');
}
