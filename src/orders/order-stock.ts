/**
 * Whether placing the order took stock out (and claimed its coupon).
 * Storefront checkout marks its first timeline event with `stockReserved`;
 * manual, imported or seeded orders have no marker and must not be restocked.
 */
export const hasReservedStock = (order: {
  timeline?: Array<{ metadata?: unknown }>;
}) =>
  Boolean(
    order.timeline?.some(
      (event) =>
        (event.metadata as Record<string, unknown> | null | undefined)
          ?.stockReserved === true,
    ),
  );
