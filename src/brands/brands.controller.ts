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
import { BrandsService } from './brands.service';
import { BrandQueryDto, CreateBrandDto, UpdateBrandDto } from './dto/brand.dto';

@ApiTags('brands')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('brands')
export class BrandsController {
  constructor(private readonly brands: BrandsService) {}

  @Get()
  @RequirePermissions('products', 'view')
  list(@Query() query: BrandQueryDto) {
    return this.brands.list(query);
  }

  @Get(':id')
  @RequirePermissions('products', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.brands.get(id);
  }

  @Post()
  @RequirePermissions('products', 'create')
  create(
    @Body() dto: CreateBrandDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.brands.create(dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Patch(':id')
  @RequirePermissions('products', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBrandDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.brands.update(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Delete(':id')
  @RequirePermissions('products', 'delete')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('force') force: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.brands.delete(id, force === 'true', {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
