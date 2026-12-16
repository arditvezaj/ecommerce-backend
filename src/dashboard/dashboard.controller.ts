import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import type { AuthenticatedUser } from '../common/types';
import { DashboardService, type DashboardRange } from './dashboard.service';

const RANGES: DashboardRange[] = ['7d', '30d', '90d'];

@ApiTags('dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('metrics')
  @RequirePermissions('dashboard', 'view')
  @ApiQuery({ name: 'range', required: false, enum: RANGES })
  metrics(
    @CurrentUser() user: AuthenticatedUser,
    @Query('range') range?: string,
  ) {
    return this.dashboard.metrics(
      RANGES.includes(range as DashboardRange)
        ? (range as DashboardRange)
        : '30d',
      user,
    );
  }
}
