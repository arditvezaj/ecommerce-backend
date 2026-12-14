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
import { AuditLogsService } from './audit-logs.service';
import { AuditLogQueryDto } from './dto/audit-log.dto';

@ApiTags('audit-logs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogs: AuditLogsService) {}

  @Get()
  @RequirePermissions('auditLogs', 'view')
  list(@Query() query: AuditLogQueryDto) {
    return this.auditLogs.list(query);
  }

  @Post('export')
  @RequirePermissions('auditLogs', 'export')
  export(
    @Body() query: AuditLogQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.auditLogs.export(query, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
