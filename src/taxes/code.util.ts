import { randomBytes } from 'crypto';

/**
 * Builds an upper-case code from free text (`'Standard shipping'` ->
 * `STANDARD_SHIPPING`) and appends a short random suffix when the base is
 * already taken, so clients that do not send a code still get a unique one.
 */
export async function generateUniqueCode(
  parts: Array<string | null | undefined>,
  exists: (code: string) => Promise<boolean>,
  fallback = 'CODE',
) {
  const base =
    parts
      .filter(Boolean)
      .join(' ')
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase()
      .slice(0, 40) || fallback;
  if (!(await exists(base))) return base;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `${base}_${randomBytes(2).toString('hex').toUpperCase()}`;
    if (!(await exists(candidate))) return candidate;
  }
  return `${base}_${randomBytes(4).toString('hex').toUpperCase()}`;
}

export const normalizeCode = (code: string) =>
  code.trim().toUpperCase().replace(/\s+/g, '_');
