import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CatalogService } from './catalog.service';
import { StoreProductQueryDto, StoreReviewQueryDto } from './dto/catalog.dto';

/** Public, unauthenticated catalog browsing for the mobile app. */
@ApiTags('store-catalog')
@Controller('store')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('config')
  config() {
    return this.catalog.config();
  }

  @Get('categories')
  categories() {
    return this.catalog.categories();
  }

  @Get('categories/:idOrSlug')
  category(@Param('idOrSlug') idOrSlug: string) {
    return this.catalog.category(idOrSlug);
  }

  @Get('brands')
  brands() {
    return this.catalog.brands();
  }

  @Get('brands/:idOrSlug')
  brand(@Param('idOrSlug') idOrSlug: string) {
    return this.catalog.brand(idOrSlug);
  }

  @Get('products')
  products(@Query() query: StoreProductQueryDto) {
    return this.catalog.products(query);
  }

  @Get('products/:idOrSlug')
  product(@Param('idOrSlug') idOrSlug: string) {
    return this.catalog.product(idOrSlug);
  }

  @Get('products/:id/reviews')
  reviews(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: StoreReviewQueryDto,
  ) {
    return this.catalog.productReviews(id, query);
  }
}
