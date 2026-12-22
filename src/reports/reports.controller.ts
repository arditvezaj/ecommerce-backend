import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ReportExportDto, ReportQueryDto } from './report.dto';
import { ReportsService } from './reports.service';

/** Each report answers `{ from, to, data, totals }`. */
@ApiTags('reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('sales')
  @RequirePermissions('reports', 'view')
  sales(@Query() query: ReportQueryDto) {
    return this.reports.sales(query);
  }

  @Get('profit')
  @RequirePermissions('reports', 'view')
  profit(@Query() query: ReportQueryDto) {
    return this.reports.profit(query);
  }

  @Get('tax')
  @RequirePermissions('reports', 'view')
  tax(@Query() query: ReportQueryDto) {
    return this.reports.tax(query);
  }

  @Get('coupons')
  @RequirePermissions('reports', 'view')
  coupons(@Query() query: ReportQueryDto) {
    return this.reports.coupons(query);
  }

  /** Stock value now; dates are ignored. */
  @Get('inventory')
  @RequirePermissions('reports', 'view')
  inventory() {
    return this.reports.inventory();
  }

  @Post('export')
  @HttpCode(200)
  @RequirePermissions('reports', 'export')
  export(@Body() dto: ReportExportDto) {
    return this.reports.export(dto.report, dto);
  }
}
