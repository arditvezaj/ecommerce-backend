import {
  Body,
  Controller,
  Get,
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
import { InventoryQueryDto, StockAdjustmentDto } from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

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
    return this.inventory.adjust(dto, user, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('export')
  @RequirePermissions('inventory', 'export')
  export(
    @Body() query: InventoryQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.inventory.export(query, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
