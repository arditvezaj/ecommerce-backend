import { Global, Module } from '@nestjs/common';
import { CustomerNotifierService } from './customer-notifier.service';
import { PushService } from './push.service';

@Global()
@Module({
  providers: [PushService, CustomerNotifierService],
  exports: [PushService, CustomerNotifierService],
})
export class PushModule {}
