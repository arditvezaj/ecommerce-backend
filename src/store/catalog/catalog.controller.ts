import {
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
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

  /** Banner copy is localized by `?lang=sq|en|de|sr`, else by Accept-Language; English is the fallback. */
  @Get('promotions')
  @ApiQuery({ name: 'lang', required: false, example: 'sq' })
  promotions(
    @Query('lang') lang?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.catalog.promotions(lang || acceptLanguage);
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
