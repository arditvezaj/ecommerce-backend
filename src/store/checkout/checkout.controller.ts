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
import { CheckoutDto } from './dto/checkout.dto';

@ApiTags('store-checkout')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store/checkout')
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Post()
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
}
