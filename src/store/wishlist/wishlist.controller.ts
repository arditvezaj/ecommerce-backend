import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../common/store.types';
import { AddWishlistItemDto } from './dto/wishlist.dto';
import { WishlistService } from './wishlist.service';

@ApiTags('store-wishlist')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store/wishlist')
export class WishlistController {
  constructor(private readonly wishlist: WishlistService) {}

  @Get()
  list(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.wishlist.list(customer.id);
  }

  @Post()
  add(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: AddWishlistItemDto,
  ) {
    return this.wishlist.add(customer.id, dto.productId);
  }

  @Delete(':productId')
  remove(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.wishlist.remove(customer.id, productId);
  }
}
