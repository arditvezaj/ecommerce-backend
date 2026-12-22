import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StaffAppGuard } from './staff-app.guard';
import { StaffAuthController } from './staff-auth.controller';
import { StaffDevicesController } from './staff-devices.controller';
import { StaffLookupController } from './staff-lookup.controller';
import { StaffLookupService } from './staff-lookup.service';

/**
 * Backend for the mobile app's staff mode (managers, workers, interns).
 * Orders, inventory and notifications reuse the admin endpoints and their
 * permission checks; this module adds only what the app needs on top.
 */
@Module({
  imports: [AuthModule],
  controllers: [
    StaffAuthController,
    StaffDevicesController,
    StaffLookupController,
  ],
  providers: [StaffLookupService, StaffAppGuard],
})
export class StaffModule {}
