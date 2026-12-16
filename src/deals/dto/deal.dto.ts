import { PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { BulkIdsDto } from '../../common/dto/bulk-ids.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export const DEAL_TYPES = [
  'percentage',
  'fixed',
  'fixed_amount',
  'free_shipping',
  'PERCENTAGE',
  'FIXED',
  'FIXED_AMOUNT',
  'FREE_SHIPPING',
];

/**
 * Parses the `active` filter from query strings or JSON bodies. Accepts
 * booleans, 'true'/'false', '1'/'0' and the dashboard's 'active'/'inactive';
 * 'all' (or empty) means no filter.
 */
const ToActiveFilter = () =>
  Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
    const raw = obj[key];
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw === 'boolean') return raw;
    const normalized = String(raw).trim().toLowerCase();
    if (['true', '1', 'active'].includes(normalized)) return true;
    if (['false', '0', 'inactive'].includes(normalized)) return false;
    if (normalized === 'all') return undefined;
    return raw;
  });

const EmptyToNull = () =>
  Transform(({ value }: { value: unknown }) => (value === '' ? null : value));

export class DealQueryDto extends PaginationQueryDto {
  @IsOptional()
  @ToActiveFilter()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  type?: string;
}

export class CreateDealDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsIn(DEAL_TYPES)
  type!: string;

  @IsNumber()
  @Min(0)
  @Max(999999)
  value!: number;

  @EmptyToNull()
  @IsOptional()
  @IsNumber()
  @Min(0)
  minimumOrderValue?: number | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @EmptyToNull()
  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @EmptyToNull()
  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @EmptyToNull()
  @IsOptional()
  @IsInt()
  @Min(1)
  usageLimit?: number | null;
}

export class UpdateDealDto extends PartialType(CreateDealDto) {}

export class BulkDealIdsDto extends BulkIdsDto {}

export class BulkDealActiveDto extends BulkIdsDto {
  @IsBoolean()
  active!: boolean;
}
