import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import { PricingService } from '../cart/pricing.service';
import { CartQuoteDto, quoteOptions } from './dto/cart.dto';

/** Cart pricing for shoppers who are not signed in (no auth). */
@ApiTags('store-cart')
@Controller('store/cart')
export class GuestCartController {
  constructor(private readonly pricing: PricingService) {}

  /**
   * Delivery methods and their price for a cart and address (works signed in
   * or not: send the lines). `available: false` = not delivered there.
   */
  @Post('shipping-options')
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  shippingOptions(@Body() dto: CartQuoteDto) {
    return this.pricing.shippingOptions(dto.items, quoteOptions(dto));
  }

  /**
   * Prices the lines of a cart kept on the device, with the same code as
   * GET /store/cart and checkout. Returns `{ items, summary }`.
   */
  @Post('quote')
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  quote(@Body() dto: CartQuoteDto) {
    return this.pricing.quoteItems(dto.items, quoteOptions(dto));
  }
}
