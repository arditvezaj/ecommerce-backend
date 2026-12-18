import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../common/types';
import { StaffLookupQueryDto } from './dto/staff.dto';
import { StaffAppGuard } from './staff-app.guard';
import { StaffLookupService } from './staff-lookup.service';

@ApiTags('staff-app')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, StaffAppGuard)
@Controller('staff/lookup')
export class StaffLookupController {
  constructor(private readonly lookups: StaffLookupService) {}

  /** Finds the order (by number) or product (by SKU) behind a scanned code. */
  @Get()
  lookup(
    @Query() query: StaffLookupQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.lookups.lookup(query.code, user.permissions);
  }
}
