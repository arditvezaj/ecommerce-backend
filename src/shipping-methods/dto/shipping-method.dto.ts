import { PartialType } from '@nestjs/swagger';
import { Alias } from '../../common/decorators/alias.decorator';
import { ToBoolean } from '../../common/decorators/to-boolean.decorator';
import {
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class ShippingMethodQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsBoolean()
  @ToBoolean()
  active?: boolean;
}

export class CreateShippingMethodDto {
  @IsString()
  @MaxLength(200)
  name!: string;

  /** Optional: generated from the name when omitted. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  code?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  /** Also accepted as `price`. */
  @Alias('price')
  @IsNumber()
  @Min(0)
  baseRate!: number;

  /** Display text such as `2-4 days`. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  estimatedDays?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsObject()
  rules?: Record<string, unknown>;
}

export class UpdateShippingMethodDto extends PartialType(
  CreateShippingMethodDto,
) {}
