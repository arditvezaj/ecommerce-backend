import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { InventoryController } from './inventory.controller';
import {
  PurchaseOrdersController,
  StocktakesController,
  StockTransfersController,
  SuppliersController,
} from './stock-operations.controller';
import { StockOperationsService } from './stock-operations.service';
import { LowStockDigestService } from './low-stock-digest.service';
import { InventoryService } from './inventory.service';

@Module({
  imports: [AuditLogsModule, PermissionsModule],
  controllers: [
    InventoryController,
    SuppliersController,
    PurchaseOrdersController,
    StockTransfersController,
    StocktakesController,
  ],
  providers: [InventoryService, LowStockDigestService, StockOperationsService],
})
export class InventoryModule {}
