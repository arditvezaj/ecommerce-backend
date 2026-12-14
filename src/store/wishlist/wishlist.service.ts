import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { STORE_PRODUCT_INCLUDE } from '../common/store-presenters';

@Injectable()
export class WishlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
  ) {}

  async list(customerId: string) {
    const rows = await this.prisma.wishlistItem.findMany({
      // Products withdrawn from sale stay saved but are hidden until active again.
      where: { customerId, product: { status: 'ACTIVE' } },
      orderBy: { createdAt: 'desc' },
      include: { product: { include: STORE_PRODUCT_INCLUDE } },
    });
    const products = await this.catalog.presentProducts(
      rows.map((row) => row.product),
    );
    return rows.map((row, index) => ({
      id: row.id,
      productId: row.productId,
      addedAt: row.createdAt,
      product: products[index],
    }));
  }

  async add(customerId: string, productId: string) {
    await this.catalog.ensureActiveProduct(productId);
    await this.prisma.wishlistItem.upsert({
      where: { customerId_productId: { customerId, productId } },
      create: { customerId, productId },
      update: {},
    });
    return this.list(customerId);
  }

  async remove(customerId: string, productId: string) {
    await this.prisma.wishlistItem.deleteMany({
      where: { customerId, productId },
    });
    return { success: true };
  }
}
