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

  /** `{ products, categories, brands }` while typing; at least 2 letters. */
  @Get('search/suggestions')
  @ApiQuery({ name: 'q', required: true })
  suggestions(@Query('q') q?: string) {
    return this.catalog.suggestions(typeof q === 'string' ? q : '');
  }

  /** `{ sizes, colors, minPrice, maxPrice }` for the filter screen. */
  @Get('filters')
  @ApiQuery({ name: 'categoryId', required: false })
  @ApiQuery({ name: 'categorySlug', required: false })
  filters(
    @Query('categoryId', new ParseUUIDPipe({ optional: true }))
    categoryId?: string,
    @Query('categorySlug') categorySlug?: string,
  ) {
    return this.catalog.filters({ categoryId, categorySlug });
  }

  @Get('products/:id/bought-together')
  boughtTogether(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.boughtTogether(id);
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
