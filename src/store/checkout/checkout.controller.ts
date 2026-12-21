import {
  Body,
  Controller,
  Headers,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type {
  AuthenticatedCustomer,
  CustomerRequest,
} from '../common/store.types';
import { CheckoutService } from './checkout.service';
import { CheckoutDto, GuestCheckoutDto } from './dto/checkout.dto';

@ApiTags('store-checkout')
@Controller('store/checkout')
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  /** The order plus `payment` (Stripe Payment Sheet parameters, or null). */
  @Post()
  @ApiBearerAuth()
  @UseGuards(CustomerJwtGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  place(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: CheckoutDto,
    @Req() req: CustomerRequest,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.checkout.checkout(customer, dto, {
      requestId: req.requestId,
      ip: req.ip,
      acceptLanguage,
    });
  }

  /**
   * Checkout without an account (no auth). The order plus `payment` and an
   * `accessToken` for /store/guest-orders/:id?token=. Keep the token on the
   * device: it is shown only here.
   */
  @Post('guest')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  placeAsGuest(
    @Body() dto: GuestCheckoutDto,
    @Req() req: CustomerRequest,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.checkout.checkoutGuest(dto, {
      requestId: req.requestId,
      ip: req.ip,
      acceptLanguage,
    });
  }
}
