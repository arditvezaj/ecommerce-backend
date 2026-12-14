import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

@Module({
  imports: [AuditLogsModule, NotificationsModule],
  controllers: [SettingsController],
  providers: [SettingsService],
})
export class SettingsModule {}
