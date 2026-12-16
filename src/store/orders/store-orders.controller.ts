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
