import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import type { AuthenticatedUser, RequestWithContext } from '../common/types';
import {
  CreateWarehouseDto,
  InventoryQueryDto,
  StockAdjustmentDto,
  UpdateWarehouseDto,
} from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

const auditContext = (user: AuthenticatedUser, req: RequestWithContext) => ({
  actorId: user.id,
  requestId: req.requestId,
  ip: req.ip,
});

@ApiTags('inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @RequirePermissions('inventory', 'view')
  list(@Query() query: InventoryQueryDto) {
    return this.inventory.list(query);
  }

  @Get('warehouses')
  @RequirePermissions('inventory', 'view')
  warehouses() {
    return this.inventory.warehouses();
  }

  @Get('warehouses/:id')
  @RequirePermissions('inventory', 'view')
  warehouse(@Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.warehouse(id);
  }

  @Post('warehouses')
  @RequirePermissions('inventory', 'create')
  createWarehouse(
    @Body() dto: CreateWarehouseDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.inventory.createWarehouse(dto, auditContext(user, req));
  }

  @Patch('warehouses/:id')
  @RequirePermissions('inventory', 'update')
  updateWarehouse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWarehouseDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.inventory.updateWarehouse(id, dto, auditContext(user, req));
  }

  @Delete('warehouses/:id')
  @RequirePermissions('inventory', 'delete')
  deleteWarehouse(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.inventory.deleteWarehouse(id, auditContext(user, req));
  }

  @Get('movements')
  @RequirePermissions('inventory', 'view')
  movements(@Query() query: InventoryQueryDto) {
    return this.inventory.movements(query);
  }

  @Post('adjustments')
  @RequirePermissions('inventory', 'update')
  adjust(
    @Body() dto: StockAdjustmentDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.inventory.adjust(dto, user, auditContext(user, req));
  }

  @Post('export')
  @RequirePermissions('inventory', 'export')
  export(
    @Body() query: InventoryQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.inventory.export(query, auditContext(user, req));
  }

  @Get(':id')
  @RequirePermissions('inventory', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.get(id);
  }
}
