import { refundableAmount } from './refund-math';

const item = (over: object = {}) => ({
  id: 'a',
  quantity: 3,
  refundedQuantity: 0,
  totalPrice: 30,
  taxRate: 20,
  discountTotal: 0,
  ...over,
});

describe('refundableAmount', () => {
  it('refunds the discounted price plus tax', () => {
    const line = item({ discountTotal: 6 });
    const order = { subtotal: 30, discountTotal: 6, items: [line] };
    expect(refundableAmount(line, 1, order)).toBe(9.6);
    expect(refundableAmount(line, 3, order)).toBe(28.8);
  });

  it('spreads the discount of older orders by price', () => {
    const line = item();
    const order = {
      subtotal: 60,
      discountTotal: 12,
      items: [line, item({ id: 'b' })],
    };
    expect(refundableAmount(line, 3, order)).toBe(28.8);
  });
});
