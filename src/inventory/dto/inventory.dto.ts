import { PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  NotEquals,
} from 'class-validator';
import { Alias } from '../../common/decorators/alias.decorator';
import { ToBoolean } from '../../common/decorators/to-boolean.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

/** The dashboard sends 'all' for "no warehouse filter". */
const AllToUndefined = () =>
  Transform(({ value }: { value: unknown }) =>
    value === 'all' || value === '' ? undefined : value,
  );

export const STOCK_ADJUSTMENT_REASONS = [
  'cycle-count',
  'damage',
  'incoming-shipment',
  'return',
  'manual-correction',
] as const;

export class InventoryQueryDto extends PaginationQueryDto {
  @AllToUndefined()
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @AllToUndefined()
  @IsOptional()
  @IsUUID()
  productId?: string;

  @AllToUndefined()
  @IsOptional()
  @IsUUID()
  variantId?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  lowStockOnly?: boolean;
}

export class StockAdjustmentDto {
  @IsUUID()
  warehouseId!: string;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsUUID()
  variantId?: string;

  /** Signed change. Also accepted as `quantity` (dashboard field name). */
  @Alias('quantity')
  @IsInt()
  @NotEquals(0)
  quantityDelta!: number;

  /** One of STOCK_ADJUSTMENT_REASONS, or free text. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @IsOptional()
  @IsBoolean()
  allowNegative?: boolean;
}

export class CreateWarehouseDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,32}$/, {
    // A catalogue key: the validation factory translates it.
    message: 'validation.warehouseCode',
  })
  code!: string;

  @IsOptional()
  @IsObject()
  address?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateWarehouseDto extends PartialType(CreateWarehouseDto) {}
