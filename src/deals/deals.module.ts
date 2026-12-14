import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { DealsController } from './deals.controller';
import { DealsService } from './deals.service';

@Module({
  imports: [AuditLogsModule],
  controllers: [DealsController],
  providers: [DealsService],
})
export class DealsModule {}
