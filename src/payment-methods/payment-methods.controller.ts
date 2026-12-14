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
  CreatePaymentMethodDto,
  PaymentMethodQueryDto,
  UpdatePaymentMethodDto,
} from './dto/payment-method.dto';
import { PaymentMethodsService } from './payment-methods.service';

@ApiTags('payment-methods')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('payment-methods')
export class PaymentMethodsController {
  constructor(private readonly methods: PaymentMethodsService) {}
  @Get() @RequirePermissions('payments', 'view') list(
    @Query() query: PaymentMethodQueryDto,
  ) {
    return this.methods.list(query);
  }
  @Get(':id')
  @RequirePermissions('payments', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.methods.get(id);
  }
  @Post() @RequirePermissions('payments', 'create') create(
    @Body() dto: CreatePaymentMethodDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.methods.create(dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
  @Patch(':id') @RequirePermissions('payments', 'update') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePaymentMethodDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.methods.update(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
  @Delete(':id') @RequirePermissions('payments', 'delete') delete(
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
