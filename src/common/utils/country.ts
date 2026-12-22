/** Country names customers type, in the store's languages, by ISO code. */
const NAMES: Record<string, string[]> = {
  XK: ['kosovo', 'kosove', 'kosova', 'ks', 'rks', 'xkx'],
  AL: ['albania', 'shqiperi', 'shqiperia', 'albanien', 'albanija'],
  MK: [
    'north macedonia',
    'macedonia',
    'maqedoni',
    'maqedonia',
    'maqedonia e veriut',
    'maqedoni e veriut',
    'nordmazedonien',
    'severna makedonija',
    'makedonija',
  ],
  ME: ['montenegro', 'mali i zi', 'mal i zi', 'crna gora'],
  RS: ['serbia', 'serbi', 'serbia', 'serbien', 'srbija'],
  DE: ['germany', 'gjermani', 'gjermania', 'deutschland', 'nemacka'],
  AT: ['austria', 'austri', 'osterreich', 'austrija'],
  CH: ['switzerland', 'zvicer', 'zvicra', 'schweiz', 'svajcarska'],
};

/** Lower case without accents: "Prishtinë" and "prishtine" are the same city. */
export const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'dj')
    .trim()
    .toLowerCase();

const BY_NAME = new Map(
  Object.entries(NAMES).flatMap(([code, names]) =>
    names.map((name) => [name, code] as const),
  ),
);

/** ISO code of a typed country ("Kosovë" → "XK"); other text upper-cased. */
export const countryCode = (value: string) =>
  BY_NAME.get(plain(value)) ?? value.trim().toUpperCase();
