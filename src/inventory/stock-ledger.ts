import { BadRequestException } from '@nestjs/common';
import type { Prisma, StockMovementType } from '@prisma/client';
import { err } from '../common/i18n/translate';

export interface StockDeltaInput {
  productId: string;
  variantId?: string | null;
  /** Signed change: negative removes stock (sale), positive returns it. */
  delta: number;
  type: StockMovementType;
  reason?: string;
  note?: string;
  actorId?: string | null;
  /** Defaults to the store's default warehouse. */
  warehouseId?: string;
  /** Reject the change if it would take product/variant stock below zero. */
  preventNegative?: boolean;
}

/**
 * Applies an incremental stock change inside a transaction: updates the
 * variant and product stock counters, the warehouse's inventory item
 * and records a stock movement. Used by storefront checkout (sale) and by
 * order cancellation/refund (return), so both paths keep the ledger in step.
 */
export async function applyStockDelta(
  tx: Prisma.TransactionClient,
  input: StockDeltaInput,
) {
  const product = await tx.product.findUnique({
    where: { id: input.productId },
    select: {
      id: true,
      name: true,
      trackInventory: true,
      availability: true,
    },
  });
  if (!product) throw new BadRequestException(err('product.gone'));
  if (!product.trackInventory) return null;

  const variantId = input.variantId ?? null;
  if (variantId) {
    const variant = await tx.productVariant.findUnique({
      where: { id: variantId },
      select: { productId: true },
    });
    if (!variant || variant.productId !== product.id) {
      throw new BadRequestException(err('product.variantMismatch'));
    }
    // Conditional update keeps concurrent checkouts from overselling.
    const updated = await tx.productVariant.updateMany({
      where: {
        id: variantId,
        ...(input.preventNegative && input.delta < 0
          ? { stock: { gte: -input.delta } }
          : {}),
      },
      data: { stock: { increment: input.delta } },
    });
    if (updated.count === 0) {
      throw new BadRequestException(
        err('inventory.insufficientStock', { name: product.name }),
      );
    }
  }

  const updatedProduct = await tx.product.updateMany({
    where: {
      id: product.id,
      ...(input.preventNegative && input.delta < 0
        ? { stock: { gte: -input.delta } }
        : {}),
    },
    data: { stock: { increment: input.delta } },
  });
  if (updatedProduct.count === 0) {
    throw new BadRequestException(
      err('inventory.insufficientStock', { name: product.name }),
    );
  }
  const { stock: nextStock } = await tx.product.findUniqueOrThrow({
    where: { id: product.id },
    select: { stock: true },
  });
  // UNAVAILABLE is set by an admin; a stock change must not undo it.
  if (product.availability !== 'UNAVAILABLE') {
    await tx.product.update({
      where: { id: product.id },
      data: { availability: nextStock <= 0 ? 'OUT_OF_STOCK' : 'AVAILABLE' },
    });
  }

  const warehouseId =
    input.warehouseId ?? (await resolveDefaultWarehouseId(tx));
  if (!warehouseId) return null;

  const existing = await tx.inventoryItem.findFirst({
    where: {
      warehouseId,
      productId: variantId ? null : product.id,
      variantId,
    },
  });
  const quantityBefore = existing?.quantity ?? 0;
  const quantityAfter = quantityBefore + input.delta;
  const item = existing
    ? await tx.inventoryItem.update({
        where: { id: existing.id },
        data: { quantity: quantityAfter },
      })
    : await tx.inventoryItem.create({
        data: {
          productId: variantId ? null : product.id,
          variantId,
          warehouseId,
          quantity: quantityAfter,
        },
      });

  return tx.stockMovement.create({
    data: {
      inventoryItemId: item.id,
      productId: product.id,
      variantId,
      warehouseId,
      type: input.type,
      quantity: input.delta,
      quantityBefore,
      quantityAfter,
      reason: input.reason,
      note: input.note,
      actorId: input.actorId ?? null,
    },
  });
}

async function resolveDefaultWarehouseId(tx: Prisma.TransactionClient) {
  const settings = await tx.appSettings.findUnique({
    where: { singleton: true },
    select: { defaultWarehouseId: true },
  });
  if (settings?.defaultWarehouseId) return settings.defaultWarehouseId;
  const warehouse = await tx.warehouse.findFirst({
    where: { active: true },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  return warehouse?.id ?? null;
}
