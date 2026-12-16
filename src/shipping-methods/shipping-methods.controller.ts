import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import type { AuthenticatedUser, RequestWithContext } from '../common/types';
import {
  CreateShippingMethodDto,
  ShippingMethodQueryDto,
  UpdateShippingMethodDto,
} from './dto/shipping-method.dto';
import { ShippingMethodsService } from './shipping-methods.service';

@ApiTags('shipping-methods')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('shipping-methods')
export class ShippingMethodsController {
  constructor(private readonly methods: ShippingMethodsService) {}
  @Get() @RequirePermissions('shipping', 'view') list(
    @Query() query: ShippingMethodQueryDto,
  ) {
    return this.methods.list(query);
  }
  @Get(':id')
  @RequirePermissions('shipping', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.methods.get(id);
  }
  @Post() @RequirePermissions('shipping', 'create') create(
    @Body() dto: CreateShippingMethodDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.methods.create(dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
  @Patch(':id') @RequirePermissions('shipping', 'update') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateShippingMethodDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.methods.update(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
  @Delete(':id') @RequirePermissions('shipping', 'delete') delete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.methods.delete(id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
