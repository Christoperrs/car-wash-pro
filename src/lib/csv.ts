export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmedStart = str.replace(/^[\t\r\n ]+/, '');
  const formulaRisk = /^[=+\-@\t\r]/.test(str) || /^[=+\-@]/.test(trimmedStart);
  const safe = formulaRisk ? `'${str}` : str;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function exportToCsv(filename: string, rows: unknown[][]): void {
  const csv = rows.map((row) => row.map(sanitizeCsvCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
