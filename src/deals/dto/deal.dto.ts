import { PartialType } from '@nestjs/swagger';
import { ToBoolean } from '../../common/decorators/to-boolean.decorator';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class DealQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsBoolean()
  @ToBoolean()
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

  @IsIn([
    'percentage',
    'fixed_amount',
    'free_shipping',
    'PERCENTAGE',
    'FIXED_AMOUNT',
    'FREE_SHIPPING',
  ])
  type!: string;

  @IsNumber()
  @Min(0)
  @Max(999999)
  value!: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @Min(1)
  usageLimit?: number;
}

export class UpdateDealDto extends PartialType(CreateDealDto) {}

export class BulkDealIdsDto {
  @IsArray()
  @IsUUID(undefined, { each: true })
  ids!: string[];
}

export class BulkDealActiveDto extends BulkDealIdsDto {
  @IsBoolean()
  active!: boolean;
}
