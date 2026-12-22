import { shippingRate } from './pricing.service';

const rate = (price: number, zone: object = {}, over: object = {}) =>
  ({
    price,
    minWeightGrams: 0,
    maxWeightGrams: null,
    zone: { active: true, countries: ['XK'], cities: [], ...zone },
    ...over,
  }) as unknown as Parameters<typeof shippingRate>[0][number];

describe('shippingRate', () => {
  it('leaves methods without zones, or without an address yet, alone', () => {
    expect(shippingRate([], 'XK', undefined, 0)).toBeUndefined();
    expect(shippingRate([rate(3)], undefined, undefined, 0)).toBeUndefined();
  });

  it('does not deliver outside its zones or weights', () => {
    expect(shippingRate([rate(3)], 'DE', undefined, 0)).toBeNull();
    const light = rate(3, {}, { maxWeightGrams: 1000 });
    expect(shippingRate([light], 'XK', undefined, 999)).toBe(light);
    expect(shippingRate([light], 'XK', undefined, 1000)).toBeNull();
    expect(
      shippingRate([rate(3, { active: false })], 'XK', undefined, 0),
    ).toBeNull();
  });

  it('prefers the city, written with or without accents', () => {
    const country = rate(2);
    const city = rate(5, { cities: ['Prishtinë'] });
    const rates = [country, city];
    expect(shippingRate(rates, 'XK', 'prishtine', 0)).toBe(city);
    expect(shippingRate(rates, 'XK', 'Pejë', 0)).toBe(country);
  });
});
