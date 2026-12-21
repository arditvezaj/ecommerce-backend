import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import type { AuthenticatedUser, RequestWithContext } from '../common/types';
import {
  OrderActionDto,
  OrderQueryDto,
  RefundRequestDto,
  UpdateOrderStatusDto,
} from './dto/order.dto';
import { InvoicesService } from '../store/invoices/invoices.service';
import { sendPdf } from '../store/invoices/store-invoices.controller';
import { OrdersService } from './orders.service';

@ApiTags('orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly invoices: InvoicesService,
  ) {}

  @Get()
  @RequirePermissions('orders', 'view')
  list(@Query() query: OrderQueryDto) {
    return this.orders.list(query);
  }

  @Get(':id')
  @RequirePermissions('orders', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(id);
  }

  /**
   * The invoice PDF the customer received, as an attachment named
   * `invoice-<number>.pdf`. 404 when the order has no invoice (its `invoice`
   * is null): staff downloads never issue a new one.
   */
  @Get(':id/invoice')
  @RequirePermissions('orders', 'view')
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'Invoice PDF (attachment).' })
  async invoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return sendPdf(res, await this.invoices.renderIssued(id));
  }

  @Patch(':id/status')
  @RequirePermissions('orders', 'update')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.orders.updateStatus(id, dto, user.id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post(':id/cancel')
  @RequirePermissions('orders', 'update')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrderActionDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.orders.cancel(id, dto, user.id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post(':id/refund')
  @RequirePermissions('orders', 'approve')
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrderActionDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.orders.refund(id, dto, user.id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  /** Staff without refund rights ask a manager to refund the order. */
  @Post(':id/refund-request')
  @RequirePermissions('orders', 'update')
  requestRefund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundRequestDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.orders.requestRefund(id, dto, user.id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post(':id/refund-request/decline')
  @RequirePermissions('orders', 'approve')
  declineRefundRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrderActionDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.orders.declineRefundRequest(id, dto, user.id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('export')
  @RequirePermissions('orders', 'export')
  export(
    @Body() query: OrderQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.orders.export(query, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
