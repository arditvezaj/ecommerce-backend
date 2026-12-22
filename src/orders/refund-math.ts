import { roundMoney, toNumber } from '../common/utils/number';

export interface RefundableItem {
  id: string;
  quantity: number;
  refundedQuantity: number;
  totalPrice: unknown;
  taxRate: unknown;
  discountTotal: unknown;
}

/**
 * What the buyer paid for `quantity` units of a line: its price minus its
 * share of the discount, plus tax. Orders from before per-line discounts
 * were stored spread the order discount by price.
 */
export function refundableAmount(
  item: RefundableItem,
  quantity: number,
  order: {
    subtotal: unknown;
    discountTotal: unknown;
    items: RefundableItem[];
  },
) {
  const line = toNumber(item.totalPrice);
  const orderDiscount = toNumber(order.discountTotal);
  const stored = order.items.reduce(
    (sum, row) => sum + toNumber(row.discountTotal),
    0,
  );
  const discount =
    orderDiscount > 0 && stored === 0
      ? (orderDiscount * line) / (toNumber(order.subtotal) || 1)
      : toNumber(item.discountTotal);
  const paid = (line - discount) * (1 + toNumber(item.taxRate) / 100);
  return roundMoney((paid * quantity) / item.quantity);
}
