import type { ExportResponse } from '../types';

export interface CsvColumn<T> {
  key: string;
  header: string;
  value?: (row: T) => unknown;
}

const escapeCsvValue = (value: unknown) => {
  if (value === null || value === undefined) return '';
  const text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = <T>(rows: T[], columns: CsvColumn<T>[]) => {
  const header = columns
    .map((column) => escapeCsvValue(column.header))
    .join(',');
  const body = rows.map((row) =>
    columns
      .map((column) => {
        const source = row as Record<string, unknown>;
        return escapeCsvValue(
          column.value ? column.value(row) : source[column.key],
        );
      })
      .join(','),
  );
  return [header, ...body].join('\n');
};

export const csvExport = (
  filename: string,
  content: string,
): ExportResponse => ({
  content,
  filename,
  mimeType: 'text/csv',
});
