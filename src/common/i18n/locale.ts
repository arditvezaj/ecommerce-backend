/** Languages the store speaks: invoices, emails and API errors. Serbian is Latin script. */
export const SUPPORTED_LOCALES = ['sq', 'en', 'de', 'sr'] as const;
export type StoreLocale = (typeof SUPPORTED_LOCALES)[number];

const isSupported = (code: string): code is StoreLocale =>
  (SUPPORTED_LOCALES as readonly string[]).includes(code);

/**
 * The first supported language in an Accept-Language header (or a bare code),
 * honouring q-values: "sr-Latn-RS,sr;q=0.9,en;q=0.8" → "sr". Null when none
 * of the listed languages is supported.
 */
export function parseLocale(header?: string | null): StoreLocale | null {
  if (!header) return null;
  const ranked = header
    .split(',')
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      const weight = q ? Number(q.slice(2)) : 1;
      return {
        code: tag.trim().toLowerCase().split(/[-_]/)[0],
        weight: Number.isFinite(weight) ? weight : 0,
        index,
      };
    })
    .filter((entry) => entry.code && entry.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const entry of ranked) {
    if (isSupported(entry.code)) return entry.code;
  }
  return null;
}

/** Order language, else the store default, else Albanian. */
export const resolveLocale = (
  ...candidates: Array<string | null | undefined>
): StoreLocale => {
  for (const candidate of candidates) {
    const code = parseLocale(candidate);
    if (code) return code;
  }
  return 'sq';
};

/** BCP 47 tag for Intl formatting; Serbian is pinned to Latin script. */
export const INTL_LOCALE: Record<StoreLocale, string> = {
  sq: 'sq-AL',
  sr: 'sr-Latn-RS',
  en: 'en-US',
  de: 'de-DE',
};
