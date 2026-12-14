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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../common/store.types';
import {
  SetReadDto,
  StoreNotificationQueryDto,
} from './dto/store-notification.dto';
import { StoreNotificationsService } from './store-notifications.service';

@ApiTags('store-notifications')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store/notifications')
export class StoreNotificationsController {
  constructor(private readonly notifications: StoreNotificationsService) {}

  @Get()
  list(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Query() query: StoreNotificationQueryDto,
  ) {
    return this.notifications.list(customer.id, query);
  }

  @Get('unread-count')
  unreadCount(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.notifications.unreadCount(customer.id);
  }

  @Patch(':id/read')
  setRead(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetReadDto,
  ) {
    return this.notifications.setRead(customer.id, id, dto.read ?? true);
  }

  @Post('read-all')
  @HttpCode(200)
  readAll(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.notifications.readAll(customer.id);
  }

  @Delete(':id')
  delete(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notifications.delete(customer.id, id);
  }
}
