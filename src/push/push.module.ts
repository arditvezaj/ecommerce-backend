import { Global, Module } from '@nestjs/common';
import { CustomerNotifierService } from './customer-notifier.service';
import { PushService } from './push.service';
import { StaffNotifierService } from './staff-notifier.service';

@Global()
@Module({
  providers: [PushService, CustomerNotifierService, StaffNotifierService],
  exports: [PushService, CustomerNotifierService, StaffNotifierService],
})
export class PushModule {}
