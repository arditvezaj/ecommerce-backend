import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { auditFrom, actorId } from '../common/request-audit';
import type { RequestWithContext } from '../common/types';
import { CheckoutService } from '../store/checkout/checkout.service';
import { sendPdf } from '../store/invoices/store-invoices.controller';
import {
  ApproveOrderDto,
  AssignOrderDto,
  CreateRefundDto,
  CreateShipmentDto,
  EditOrderDto,
  MarkPaidDto,
  ReceiveReturnDto,
  RefundReturnDto,
  ReturnDecisionDto,
  ReturnQueryDto,
  StaffOrderDto,
  UpdateShipmentDto,
} from './dto/order-operations.dto';
import { OrderDocumentsService } from './order-documents.service';
import { OrderOperationsService } from './order-operations.service';
import { OrdersService } from './orders.service';
import { RefundsService } from './refunds.service';
import { ReturnsService } from './returns.service';
import { ShipmentsService } from './shipments.service';

@ApiTags('orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('orders')
export class OrderOperationsController {
  constructor(
    private readonly operations: OrderOperationsService,
    private readonly orders: OrdersService,
    private readonly refunds: RefundsService,
    private readonly shipments: ShipmentsService,
    private readonly documents: OrderDocumentsService,
    private readonly checkout: CheckoutService,
  ) {}

  /** Phone or counter order, paid offline. Priced and stocked like an app order. */
  @Post()
  @RequirePermissions('orders', 'create')
  async create(
    @Body() dto: StaffOrderDto,
    @Req() req: RequestWithContext,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    const { id } = await this.checkout.checkoutByStaff(dto, {
      requestId: req.requestId,
      ip: req.ip,
      acceptLanguage,
      actorId: actorId(req),
    });
    return this.orders.get(id);
  }

  /** Lines, address or delivery method; only before payment and shipping. */
  @Patch(':id')
  @RequirePermissions('orders', 'update')
  edit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.operations.edit(id, dto, auditFrom(req));
  }

  /** Records a cash or bank payment. */
  @Post(':id/mark-paid')
  @HttpCode(200)
  @RequirePermissions('orders', 'update')
  markPaid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkPaidDto,
    @Req() req: RequestWithContext,
  ) {
    return this.operations.markPaid(id, dto, auditFrom(req));
  }

  /** Releases an order held because of settings.orderApprovalThreshold. */
  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions('orders', 'approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.operations.approve(id, dto.note, auditFrom(req));
  }

  @Patch(':id/assignee')
  @RequirePermissions('orders', 'update')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.operations.assign(id, dto, auditFrom(req));
  }

  @Get(':id/refunds')
  @RequirePermissions('orders', 'view')
  listRefunds(@Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.list(id);
  }

  /** Partial refund: `{ refund, order }`. POST /orders/:id/refund refunds everything. */
  @Post(':id/refunds')
  @RequirePermissions('orders', 'approve')
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateRefundDto,
    @Req() req: RequestWithContext,
  ) {
    return this.refunds.create(id, dto, {
      actorId: actorId(req),
      audit: auditFrom(req),
    });
  }

  @Get(':id/refunds/:refundId/credit-note')
  @RequirePermissions('orders', 'view')
  @ApiProduces('application/pdf')
  async creditNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('refundId', ParseUUIDPipe) refundId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return sendPdf(res, await this.documents.creditNote(refundId, { id }));
  }

  /** `?shipmentId=` for one parcel. */
  @Get(':id/packing-slip')
  @RequirePermissions('orders', 'view')
  @ApiProduces('application/pdf')
  async packingSlip(
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
    @Query('shipmentId', new ParseUUIDPipe({ optional: true }))
    shipmentId?: string,
  ) {
    return sendPdf(res, await this.documents.packingSlip(id, shipmentId));
  }

  @Post(':id/shipments')
  @RequirePermissions('orders', 'update')
  ship(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateShipmentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.shipments.create(id, dto, actorId(req), auditFrom(req));
  }

  @Patch(':id/shipments/:shipmentId')
  @RequirePermissions('orders', 'update')
  updateShipment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @Body() dto: UpdateShipmentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.shipments.update(
      id,
      shipmentId,
      dto,
      actorId(req),
      auditFrom(req),
    );
  }
}

@ApiTags('returns')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('returns')
export class ReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  @Get()
  @RequirePermissions('orders', 'view')
  list(@Query() query: ReturnQueryDto) {
    return this.returns.list(query);
  }

  @Get(':id')
  @RequirePermissions('orders', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.returns.get(id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions('orders', 'approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnDecisionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.returns.decide(
      id,
      true,
      dto.note,
      actorId(req),
      auditFrom(req),
    );
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('orders', 'approve')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnDecisionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.returns.decide(
      id,
      false,
      dto.note,
      actorId(req),
      auditFrom(req),
    );
  }

  /** The goods arrived; `restock: false` when they can't be sold again. */
  @Post(':id/receive')
  @HttpCode(200)
  @RequirePermissions('orders', 'update')
  receive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceiveReturnDto,
    @Req() req: RequestWithContext,
  ) {
    return this.returns.receive(
      id,
      dto.restock !== false,
      actorId(req),
      auditFrom(req),
    );
  }

  @Post(':id/refund')
  @HttpCode(200)
  @RequirePermissions('orders', 'approve')
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundReturnDto,
    @Req() req: RequestWithContext,
  ) {
    return this.returns.refund(id, dto, actorId(req), auditFrom(req));
  }
}
