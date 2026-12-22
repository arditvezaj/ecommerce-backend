import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { ShippingZonesController } from './shipping-zones.controller';
import { ShippingZonesService } from './shipping-zones.service';

@Module({
  imports: [AuditLogsModule],
  controllers: [ShippingZonesController],
  providers: [ShippingZonesService],
})
export class ShippingZonesModule {}
