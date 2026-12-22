import { Injectable, NotFoundException } from '@nestjs/common';
import { err } from '../common/i18n/translate';
import { toNumber } from '../common/utils/number';
import type { PermissionMap } from '../common/types';
import { PermissionsService } from '../permissions/permissions.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Resolves a scanned or typed code in the staff app: the barcode or SKU of a
 * product or variant; order labels carry the order number. Only kinds the
 * caller may view are searched.
 */
@Injectable()
export class StaffLookupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}

  async lookup(rawCode: string, permissions: PermissionMap) {
    const code = rawCode.trim();
    const canOrders = this.permissions.hasPermission(
      permissions,
      'orders',
      'view',
    );
    const canProducts = this.permissions.hasPermission(
      permissions,
      'products',
      'view',
    );

    if (canOrders) {
      const order = await this.prisma.order.findFirst({
        where: { number: { equals: code, mode: 'insensitive' } },
        select: { id: true, number: true, status: true },
      });
      if (order) {
        return {
          kind: 'order' as const,
          order: {
            id: order.id,
            orderNumber: order.number,
            status: order.status.toLowerCase(),
          },
        };
      }
    }

    if (canProducts) {
      const variant = await this.prisma.productVariant.findFirst({
        where: {
          OR: [
            { sku: { equals: code, mode: 'insensitive' } },
            { barcode: code },
          ],
        },
        select: {
          id: true,
          name: true,
          sku: true,
          stock: true,
          productId: true,
        },
      });
      const product = await this.prisma.product.findFirst({
        where: variant
          ? { id: variant.productId }
          : {
              OR: [
                { sku: { equals: code, mode: 'insensitive' } },
                { barcode: code },
              ],
            },
        include: {
          images: { orderBy: { position: 'asc' }, take: 1 },
          variants: {
            orderBy: { name: 'asc' },
            select: { id: true, name: true, sku: true, stock: true },
          },
        },
      });
      if (product) {
        return {
          kind: 'product' as const,
          product: {
            id: product.id,
            name: product.name,
            sku: product.sku,
            barcode: product.barcode,
            status: product.status.toLowerCase(),
            imageUrl: product.images[0]?.url ?? null,
            price: toNumber(product.discountPrice ?? product.basePrice),
            stock: product.stock,
            lowStockThreshold: product.lowStockThreshold,
            trackInventory: product.trackInventory,
            variants: product.variants,
            matchedVariantId: variant?.id ?? null,
          },
        };
      }
    }

    throw new NotFoundException(err('lookup.nothingFound', { code }));
  }
}
