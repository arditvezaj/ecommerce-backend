import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CreateReturnDto } from '../../orders/dto/order-operations.dto';
import { OrderDocumentsService } from '../../orders/order-documents.service';
import { ReturnsService } from '../../orders/returns.service';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../common/store.types';
import { sendPdf } from '../invoices/store-invoices.controller';
import { StoreOrdersService } from './store-orders.service';

const GUEST_THROTTLE = { default: { limit: 30, ttl: 60_000 } };

@ApiTags('store-returns')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store')
export class StoreReturnsController {
  constructor(
    private readonly returns: ReturnsService,
    private readonly documents: OrderDocumentsService,
  ) {}

  @Get('returns')
  list(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.returns.listFor({ customerId: customer.id });
  }

  @Post('returns/:id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.returns.cancelFor({ id, customerId: customer.id });
  }

  /** `{ canReturn, returnUntil, items: [{ orderItemId, returnableQuantity }] }` */
  @Get('orders/:id/returns/eligibility')
  eligibility(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.returns.eligibility({ id, customerId: customer.id });
  }

  @Get('orders/:id/returns')
  forOrder(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.returns.listFor({ orderId: id, customerId: customer.id });
  }

  @Post('orders/:id/returns')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateReturnDto,
  ) {
    return this.returns.request({ id, customerId: customer.id }, dto);
  }

  @Get('orders/:id/refunds/:refundId/credit-note')
  @ApiProduces('application/pdf')
  async creditNote(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('refundId', ParseUUIDPipe) refundId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return sendPdf(
      res,
      await this.documents.creditNote(refundId, {
        id,
        customerId: customer.id,
      }),
    );
  }
}

/** Returns of guest orders, opened with the order's access token. */
@ApiTags('store-guest-orders')
@Controller('store/guest-orders/:id/returns')
export class GuestReturnsController {
  constructor(
    private readonly returns: ReturnsService,
    private readonly orders: StoreOrdersService,
  ) {}

  @Get()
  @Throttle(GUEST_THROTTLE)
  @ApiQuery({ name: 'token', required: true })
  async list(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('token') token?: string,
  ) {
    await this.orders.assertGuestAccess(id, token);
    return this.returns.listFor({ orderId: id });
  }

  @Get('eligibility')
  @Throttle(GUEST_THROTTLE)
  @ApiQuery({ name: 'token', required: true })
  async eligibility(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('token') token?: string,
  ) {
    await this.orders.assertGuestAccess(id, token);
    return this.returns.eligibility({ id });
  }

  @Post()
  @Throttle(GUEST_THROTTLE)
  @ApiQuery({ name: 'token', required: true })
  async create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateReturnDto,
    @Query('token') token?: string,
  ) {
    await this.orders.assertGuestAccess(id, token);
    return this.returns.request({ id }, dto);
  }
}
