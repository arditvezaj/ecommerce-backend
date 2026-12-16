import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../common/store.types';
import { CartService } from './cart.service';
import {
  AddCartItemDto,
  CartQuoteQueryDto,
  MergeCartDto,
  UpdateCartItemDto,
  ValidateCouponDto,
} from './dto/cart.dto';

@ApiTags('store-cart')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store')
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get('cart')
  get(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Query() query: CartQuoteQueryDto,
  ) {
    return this.cart.get(customer.id, query);
  }

  @Post('cart/items')
  addItem(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: AddCartItemDto,
  ) {
    return this.cart.addItem(customer.id, dto);
  }

  @Patch('cart/items/:id')
  updateItem(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCartItemDto,
  ) {
    return this.cart.updateItem(customer.id, id, dto.quantity);
  }

  @Delete('cart/items/:id')
  removeItem(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.cart.removeItem(customer.id, id);
  }

  @Delete('cart')
  clear(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.cart.clear(customer.id);
  }

  @Post('cart/merge')
  @HttpCode(200)
  merge(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: MergeCartDto,
  ) {
    return this.cart.merge(customer.id, dto.items);
  }

  @Post('coupons/validate')
  @HttpCode(200)
  validateCoupon(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: ValidateCouponDto,
  ) {
    return this.cart.validateCoupon(customer.id, dto.code);
  }
}
