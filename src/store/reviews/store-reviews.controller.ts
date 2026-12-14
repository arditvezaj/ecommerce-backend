import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../common/store.types';
import {
  CreateStoreReviewDto,
  MyReviewsQueryDto,
} from './dto/store-review.dto';
import { StoreReviewsService } from './store-reviews.service';

@ApiTags('store-reviews')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store')
export class StoreReviewsController {
  constructor(private readonly reviews: StoreReviewsService) {}

  @Post('products/:id/reviews')
  create(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) productId: string,
    @Body() dto: CreateStoreReviewDto,
  ) {
    return this.reviews.create(customer, productId, dto);
  }

  @Get('reviews/mine')
  mine(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Query() query: MyReviewsQueryDto,
  ) {
    return this.reviews.mine(customer.id, query);
  }
}
