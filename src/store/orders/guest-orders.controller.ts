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
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { CustomerRequest } from '../common/store.types';
import { InvoicesService } from '../invoices/invoices.service';
import { StoreCancelOrderDto } from './dto/store-order.dto';
import { StoreOrdersService } from './store-orders.service';

/** Same limits for every guest-order route: each one checks a secret token. */
const GUEST_THROTTLE = { default: { limit: 30, ttl: 60_000 } };

/**
 * Orders placed with guest checkout, opened with the `accessToken` returned
 * by POST /store/checkout/guest (no account, no Bearer token). A wrong token
 * answers 404, like a missing order.
 */
@ApiTags('store-guest-orders')
@Controller('store/guest-orders')
export class GuestOrdersController {
  constructor(
    private readonly orders: StoreOrdersService,
    private readonly invoices: InvoicesService,
  ) {}

  @Get(':id')
  @Throttle(GUEST_THROTTLE)
  @ApiQuery({ name: 'token', required: true })
  get(@Param('id', ParseUUIDPipe) id: string, @Query('token') token?: string) {
    return this.orders.getForGuest(id, token);
  }

  /** `{ url, expiresAt }`: a 5-minute link that downloads the invoice PDF. */
  @Post(':id/invoice/link')
  @HttpCode(200)
  @Throttle(GUEST_THROTTLE)
  @ApiQuery({ name: 'token', required: true })
  @ApiOkResponse({ description: '{ url, expiresAt }' })
  async invoiceLink(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('token') token?: string,
  ) {
    await this.orders.assertGuestAccess(id, token);
    return this.invoices.signedGuestLink(id);
  }

  /** Same rules as signed-in cancellation (`canCancel`); card payments are refunded. */
  @Post(':id/cancel')
  @HttpCode(200)
  @Throttle(GUEST_THROTTLE)
  @ApiQuery({ name: 'token', required: true })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StoreCancelOrderDto,
    @Req() req: CustomerRequest,
    @Query('token') token?: string,
  ) {
    return this.orders.cancelForGuest(id, token, dto.reason, {
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  /** `{ payment }`: Payment Sheet parameters to retry paying an unpaid online order. */
  @Post(':id/payment')
  @HttpCode(200)
  @Throttle(GUEST_THROTTLE)
  @ApiQuery({ name: 'token', required: true })
  pay(@Param('id', ParseUUIDPipe) id: string, @Query('token') token?: string) {
    return this.orders.payForGuest(id, token);
  }
}
