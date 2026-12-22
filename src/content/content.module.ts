import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import {
  FaqsController,
  PagesController,
  StoreContentController,
} from './content.controller';
import { ContentService } from './content.service';

@Module({
  imports: [AuditLogsModule],
  controllers: [FaqsController, PagesController, StoreContentController],
  providers: [ContentService],
})
export class ContentModule {}
