import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { ProfileController, UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [AuditLogsModule, PermissionsModule],
  controllers: [UsersController, ProfileController],
  providers: [UsersService],
})
export class UsersModule {}
