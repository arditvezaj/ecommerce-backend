import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { BrandsController } from './brands.controller';
import { BrandsService } from './brands.service';

@Module({
  imports: [AuditLogsModule],
  controllers: [BrandsController],
  providers: [BrandsService],
})
export class BrandsModule {}
