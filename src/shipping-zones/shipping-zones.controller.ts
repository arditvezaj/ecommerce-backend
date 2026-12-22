import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { auditFrom } from '../common/request-audit';
import type { RequestWithContext } from '../common/types';
import {
  CreateShippingZoneDto,
  UpdateShippingZoneDto,
} from './shipping-zone.dto';
import { ShippingZonesService } from './shipping-zones.service';

@ApiTags('shipping-zones')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('shipping-zones')
export class ShippingZonesController {
  constructor(private readonly zones: ShippingZonesService) {}

  @Get()
  @RequirePermissions('shipping', 'view')
  list() {
    return this.zones.list();
  }

  @Get(':id')
  @RequirePermissions('shipping', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.zones.get(id);
  }

  @Post()
  @RequirePermissions('shipping', 'create')
  create(@Body() dto: CreateShippingZoneDto, @Req() req: RequestWithContext) {
    return this.zones.create(dto, auditFrom(req));
  }

  @Patch(':id')
  @RequirePermissions('shipping', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateShippingZoneDto,
    @Req() req: RequestWithContext,
  ) {
    return this.zones.update(id, dto, auditFrom(req));
  }

  @Delete(':id')
  @RequirePermissions('shipping', 'delete')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.zones.delete(id, auditFrom(req));
  }
}
