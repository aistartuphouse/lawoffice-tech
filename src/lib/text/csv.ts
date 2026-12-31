/**
 * Rows as a CSV file that spreadsheets open correctly. Text that a spreadsheet
 * would run as a formula is kept as plain text.
 */
export function toCsv(rows: Array<Array<string | undefined>>): string {
  const cell = (value = "") => {
    const safe = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  // The mark at the start tells Excel the text is UTF-8.
  return `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
