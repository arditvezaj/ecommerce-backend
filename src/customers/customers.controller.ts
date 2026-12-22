import {
  Body,
  Controller,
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
import { auditFrom } from '../common/request-audit';
import type { AuthenticatedUser, RequestWithContext } from '../common/types';
import { CustomersService } from './customers.service';
import {
  AdjustPointsDto,
  CustomerQueryDto,
  UpdateCustomerDto,
  UpdateCustomerStatusDto,
} from './dto/customer.dto';

/**
 * Admin management of storefront (mobile app) customers. Guarded by the
 * `users` permission module, since customers are people records.
 */
@ApiTags('customers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('users', 'view')
  list(@Query() query: CustomerQueryDto) {
    return this.customers.list(query);
  }

  @Post('export')
  @RequirePermissions('users', 'export')
  export(
    @Body() query: CustomerQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.customers.export(query, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Get(':id')
  @RequirePermissions('users', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.customers.get(id);
  }

  /** `{ points, history }` */
  @Get(':id/points')
  @RequirePermissions('users', 'view')
  points(@Param('id', ParseUUIDPipe) id: string) {
    return this.customers.points(id);
  }

  @Post(':id/points')
  @RequirePermissions('users', 'update')
  adjustPoints(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustPointsDto,
    @Req() req: RequestWithContext,
  ) {
    return this.customers.adjustPoints(id, dto, auditFrom(req));
  }

  @Patch(':id')
  @RequirePermissions('users', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.customers.update(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Patch(':id/status')
  @RequirePermissions('users', 'update')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.customers.updateStatus(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
