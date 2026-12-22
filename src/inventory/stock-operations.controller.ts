import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { auditFrom } from '../common/request-audit';
import type { RequestWithContext } from '../common/types';
import {
  CreatePurchaseOrderDto,
  CreateStocktakeDto,
  CreateSupplierDto,
  CreateTransferDto,
  PurchaseOrderQueryDto,
  ReceivePurchaseOrderDto,
  SaveCountsDto,
  SupplierQueryDto,
  UpdatePurchaseOrderDto,
  UpdateSupplierDto,
} from './dto/stock-operations.dto';
import { StockOperationsService } from './stock-operations.service';

@ApiTags('inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly stock: StockOperationsService) {}

  @Get()
  @RequirePermissions('inventory', 'view')
  list(@Query() query: SupplierQueryDto) {
    return this.stock.suppliers(query);
  }

  @Get(':id')
  @RequirePermissions('inventory', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.stock.supplier(id);
  }

  @Post()
  @RequirePermissions('inventory', 'create')
  create(@Body() dto: CreateSupplierDto, @Req() req: RequestWithContext) {
    return this.stock.createSupplier(dto, auditFrom(req));
  }

  @Patch(':id')
  @RequirePermissions('inventory', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
    @Req() req: RequestWithContext,
  ) {
    return this.stock.updateSupplier(id, dto, auditFrom(req));
  }

  @Delete(':id')
  @RequirePermissions('inventory', 'delete')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.stock.deleteSupplier(id, auditFrom(req));
  }
}

@ApiTags('inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly stock: StockOperationsService) {}

  @Get()
  @RequirePermissions('inventory', 'view')
  list(@Query() query: PurchaseOrderQueryDto) {
    return this.stock.purchaseOrders(query);
  }

  @Get(':id')
  @RequirePermissions('inventory', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.stock.purchaseOrder(id);
  }

  @Post()
  @RequirePermissions('inventory', 'create')
  create(@Body() dto: CreatePurchaseOrderDto, @Req() req: RequestWithContext) {
    return this.stock.createPurchaseOrder(dto, auditFrom(req));
  }

  @Patch(':id')
  @RequirePermissions('inventory', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.stock.updatePurchaseOrder(id, dto, auditFrom(req));
  }

  @Post(':id/order')
  @HttpCode(200)
  @RequirePermissions('inventory', 'update')
  order(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.stock.orderPurchase(id, auditFrom(req));
  }

  @Post(':id/receive')
  @HttpCode(200)
  @RequirePermissions('inventory', 'update')
  receive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceivePurchaseOrderDto,
    @Req() req: RequestWithContext,
  ) {
    return this.stock.receivePurchase(id, dto, auditFrom(req));
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('inventory', 'update')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.stock.cancelPurchase(id, auditFrom(req));
  }
}

@ApiTags('inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('stock-transfers')
export class StockTransfersController {
  constructor(private readonly stock: StockOperationsService) {}

  @Get()
  @RequirePermissions('inventory', 'view')
  list(@Query() query: PaginationQueryDto) {
    return this.stock.transfers(query);
  }

  @Post()
  @RequirePermissions('inventory', 'update')
  create(@Body() dto: CreateTransferDto, @Req() req: RequestWithContext) {
    return this.stock.transfer(dto, auditFrom(req));
  }
}

@ApiTags('inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('stocktakes')
export class StocktakesController {
  constructor(private readonly stock: StockOperationsService) {}

  @Get()
  @RequirePermissions('inventory', 'view')
  list(@Query() query: PaginationQueryDto) {
    return this.stock.stocktakes(query);
  }

  @Get(':id')
  @RequirePermissions('inventory', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.stock.stocktake(id);
  }

  @Post()
  @RequirePermissions('inventory', 'update')
  create(@Body() dto: CreateStocktakeDto, @Req() req: RequestWithContext) {
    return this.stock.startStocktake(dto, auditFrom(req));
  }

  @Patch(':id/counts')
  @RequirePermissions('inventory', 'update')
  counts(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveCountsDto) {
    return this.stock.saveCounts(id, dto);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @RequirePermissions('inventory', 'update')
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.stock.completeStocktake(id, auditFrom(req));
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('inventory', 'update')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.stock.cancelStocktake(id, auditFrom(req));
  }
}
