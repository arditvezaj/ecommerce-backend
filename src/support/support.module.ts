import { Module } from '@nestjs/common';
import {
  StoreSupportController,
  SupportController,
} from './support.controller';
import { SupportService } from './support.service';

@Module({
  controllers: [SupportController, StoreSupportController],
  providers: [SupportService],
})
export class SupportModule {}
