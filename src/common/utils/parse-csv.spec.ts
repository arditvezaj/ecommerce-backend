import { parseCsv } from './parse-csv';

describe('parseCsv', () => {
  it('reads quoted commas, quotes and line breaks', () => {
    expect(
      parseCsv(
        '\uFEFFSKU,Base Price,Name\r\nA-1,9.50,"Mug, ""big""\nblue"\r\n',
      ),
    ).toEqual([{ sku: 'A-1', baseprice: '9.50', name: 'Mug, "big"\nblue' }]);
  });

  it('accepts semicolons (Excel in German or Albanian) and skips blank lines', () => {
    expect(parseCsv('sku;stock\nA;1\n\n;\nB;2')).toEqual([
      { sku: 'A', stock: '1' },
      { sku: 'B', stock: '2' },
    ]);
  });

  it('returns nothing for an empty file', () => {
    expect(parseCsv('')).toEqual([]);
  });
});
