import { ConflictException, Injectable } from '@nestjs/common';
import { collectionResponse, toSkipTake } from '../../common/utils/pagination';
import { StorageService } from '../../common/storage/storage.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { presentPublicReview } from '../common/store-presenters';
import type { AuthenticatedCustomer } from '../common/store.types';
import {
  CreateStoreReviewDto,
  MyReviewsQueryDto,
} from './dto/store-review.dto';
import { err } from '../../common/i18n/translate';

@Injectable()
export class StoreReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly storage: StorageService,
  ) {}

  async create(
    customer: AuthenticatedCustomer,
    productId: string,
    dto: CreateStoreReviewDto,
  ) {
    await this.catalog.ensureActiveProduct(productId);
    const existing = await this.prisma.review.findFirst({
      where: { customerId: customer.id, productId },
      select: { id: true },
    });
    if (existing) throw new ConflictException(err('review.alreadyReviewed'));

    // Reviews are moderated in the admin dashboard before they are published.
    const review = await this.prisma.review.create({
      data: {
        productId,
        customerId: customer.id,
        customerName: customer.name,
        customerEmail: customer.email,
        rating: dto.rating,
        title: dto.title?.trim() || undefined,
        content: dto.comment.trim(),
        images: this.storage.assertUploaded(dto.images),
        status: 'PENDING',
      },
      include: { product: { select: { name: true } } },
    });
    return this.present(
      review,
      await this.verifiedPurchase(customer.id, productId),
    );
  }

  async mine(customerId: string, query: MyReviewsQueryDto) {
    const where = { customerId };
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.review.findMany({
        where,
        include: { product: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        ...toSkipTake(query),
      }),
      this.prisma.review.count({ where }),
    ]);
    return collectionResponse(
      rows.map((row) => this.present(row)),
      totalItems,
      query,
    );
  }

  private async verifiedPurchase(customerId: string, productId: string) {
    const count = await this.prisma.orderItem.count({
      where: { productId, order: { customerId, status: 'DELIVERED' } },
    });
    return count > 0;
  }

  private present(review: any, verifiedPurchase?: boolean) {
    return {
      ...presentPublicReview(review),
      productName: review.product?.name ?? null,
      status: String(review.status).toLowerCase(),
      ...(verifiedPurchase === undefined ? {} : { verifiedPurchase }),
    };
  }
}
