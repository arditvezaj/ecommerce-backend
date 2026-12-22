import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import type { AuthenticatedUser } from '../common/types';
import {
  CreateTicketDto,
  SupportMessageDto,
} from '../store/account/account.dto';
import { CurrentCustomer } from '../store/auth/current-customer.decorator';
import { CustomerJwtGuard } from '../store/auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../store/common/store.types';
import { TicketQueryDto, TicketReplyDto, UpdateTicketDto } from './support.dto';
import { SupportService } from './support.service';

@ApiTags('support')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('support/tickets')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  @RequirePermissions('support', 'view')
  list(@Query() query: TicketQueryDto) {
    return this.support.list(query);
  }

  @Get(':id')
  @RequirePermissions('support', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.support.get(id);
  }

  /** Answers the customer (app notification, push and email). */
  @Post(':id/messages')
  @RequirePermissions('support', 'update')
  reply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketReplyDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.support.reply(id, dto.message, user.id);
  }

  @Patch(':id')
  @RequirePermissions('support', 'update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTicketDto) {
    return this.support.update(id, dto);
  }
}

@ApiTags('store-support')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store/support/tickets')
export class StoreSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  list(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.support.listFor(customer.id);
  }

  @Get(':id')
  get(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.support.getFor(customer.id, id);
  }

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  open(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: CreateTicketDto,
  ) {
    return this.support.open(customer, dto);
  }

  @Post(':id/messages')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  write(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SupportMessageDto,
  ) {
    return this.support.writeFor(customer, id, dto);
  }
}
