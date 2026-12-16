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
import { CreateTaxDto, TaxQueryDto, UpdateTaxDto } from './dto/tax.dto';
import { TaxesService } from './taxes.service';

@ApiTags('taxes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('taxes')
export class TaxesController {
  constructor(private readonly taxes: TaxesService) {}
  @Get() @RequirePermissions('taxes', 'view') list(
    @Query() query: TaxQueryDto,
  ) {
    return this.taxes.list(query);
  }
  @Get(':id')
  @RequirePermissions('taxes', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.taxes.get(id);
  }
  @Post() @RequirePermissions('taxes', 'create') create(
    @Body() dto: CreateTaxDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.taxes.create(dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
  @Patch(':id') @RequirePermissions('taxes', 'update') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaxDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.taxes.update(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
  @Delete(':id') @RequirePermissions('taxes', 'delete') delete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.taxes.delete(id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
