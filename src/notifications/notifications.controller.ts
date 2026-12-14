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
  BulkNotificationIdsDto,
  CreateNotificationDto,
  NotificationQueryDto,
  UpdateNotificationDto,
} from './dto/notification.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @RequirePermissions('notifications', 'view')
  list(@Query() query: NotificationQueryDto) {
    return this.notifications.list(query);
  }

  @Post()
  @RequirePermissions('notifications', 'create')
  create(
    @Body() dto: CreateNotificationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.notifications.create(dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Patch(':id')
  @RequirePermissions('notifications', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNotificationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.notifications.update(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Delete(':id')
  @RequirePermissions('notifications', 'delete')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.notifications.delete(id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Patch(':id/read')
  @RequirePermissions('notifications', 'update')
  read(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.notifications.read(id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('bulk-read')
  @RequirePermissions('notifications', 'update')
  bulkRead(
    @Body() dto: BulkNotificationIdsDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.notifications.bulkRead(dto.ids, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('mark-all-read')
  @RequirePermissions('notifications', 'update')
  markAllRead(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.notifications.markAllRead(undefined, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('bulk-delete')
  @RequirePermissions('notifications', 'delete')
  bulkDelete(
    @Body() dto: BulkNotificationIdsDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.notifications.bulkDelete(dto.ids, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('export')
  @RequirePermissions('notifications', 'export')
  export(
    @Body() query: NotificationQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.notifications.export(query, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
