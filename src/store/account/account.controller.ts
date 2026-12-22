import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../common/store.types';
import {
  AcceptTermsDto,
  CreateStockAlertDto,
  GiftCardBalanceDto,
  ProductRefDto,
} from './account.dto';
import { AccountService } from './account.service';

@ApiTags('store-account')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get('alerts')
  alerts(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.account.alerts(customer.id);
  }

  /** Tell me when it is back, or when it gets cheaper than now. */
  @Post('alerts')
  createAlert(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: CreateStockAlertDto,
  ) {
    return this.account.createAlert(customer.id, dto);
  }

  @Delete('alerts/:id')
  deleteAlert(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.account.deleteAlert(customer.id, id);
  }

  @Get('recently-viewed')
  recentlyViewed(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.account.recentlyViewed(customer.id);
  }

  @Post('recently-viewed')
  @HttpCode(200)
  recordView(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: ProductRefDto,
  ) {
    return this.account.recordView(customer.id, dto.productId);
  }

  @Post('orders/:id/reorder')
  @HttpCode(200)
  reorder(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.account.reorder(customer.id, id);
  }

  /** Points, what they are worth, history and the customer's referral code. */
  @Get('loyalty')
  loyalty(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.account.loyalty(customer.id);
  }

  @Post('auth/me/accept-terms')
  @HttpCode(200)
  acceptTerms(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: AcceptTermsDto,
  ) {
    return this.account.acceptTerms(customer.id, dto.version);
  }

  /** All data stored about the customer, as JSON. */
  @Get('auth/me/export')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header('Content-Disposition', 'attachment; filename="my-data.json"')
  export(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.account.export(customer.id);
  }
}

@ApiTags('store-checkout')
@Controller('store/gift-cards')
export class StoreGiftCardsController {
  constructor(private readonly account: AccountService) {}

  /** `{ last4, balance, expiresAt }`; tight limit, because the code is money. */
  @Post('balance')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  balance(@Body() dto: GiftCardBalanceDto) {
    return this.account.giftCardBalance(dto.code);
  }
}
