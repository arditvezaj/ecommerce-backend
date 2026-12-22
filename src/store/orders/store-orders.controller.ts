import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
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
import { StoreCancelOrderDto, StoreOrderQueryDto } from './dto/store-order.dto';
import { StoreOrdersService } from './store-orders.service';

@ApiTags('store-orders')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store/orders')
export class StoreOrdersController {
  constructor(private readonly orders: StoreOrdersService) {}

  @Get()
  list(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Query() query: StoreOrderQueryDto,
  ) {
    return this.orders.list(customer.id, query);
  }

  @Get(':id')
  get(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.orders.get(customer.id, id);
  }

  /**
   * `{ payment }`: Stripe Payment Sheet parameters to pay (or retry paying) a
   * pending online order. 409 payment.notPayable when the order is paid,
   * cancelled or uses an offline method.
   */
  @Post(':id/payment')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  pay(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.orders.pay(customer.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StoreCancelOrderDto,
    @Req() req: CustomerRequest,
  ) {
    return this.orders.cancel(customer.id, id, dto.reason, {
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
