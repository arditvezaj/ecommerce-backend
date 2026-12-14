import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { TaxesController } from './taxes.controller';
import { TaxesService } from './taxes.service';

@Module({
  imports: [AuditLogsModule],
  controllers: [TaxesController],
  providers: [TaxesService],
})
export class TaxesModule {}
