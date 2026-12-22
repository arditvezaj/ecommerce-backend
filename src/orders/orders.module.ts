import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { StoreModule } from '../store/store.module';
import {
  OrderOperationsController,
  ReturnsController,
} from './order-operations.controller';
import { OrderOperationsService } from './order-operations.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { ShipmentsService } from './shipments.service';

@Module({
  imports: [AuditLogsModule, StoreModule],
  controllers: [OrdersController, OrderOperationsController, ReturnsController],
  providers: [OrdersService, OrderOperationsService, ShipmentsService],
  exports: [OrdersService],
})
export class OrdersModule {}
