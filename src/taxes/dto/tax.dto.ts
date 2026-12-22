import { PartialType } from '@nestjs/swagger';
import { ToBoolean } from '../../common/decorators/to-boolean.decorator';
import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class TaxQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsBoolean()
  @ToBoolean()
  active?: boolean;
}

export class CreateTaxDto {
  @IsString()
  @MaxLength(200)
  name!: string;

  /** Optional: generated from name/region when omitted. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  code?: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  rate!: number;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsString()
  region?: string;

  /** Matches Product.taxClass, e.g. "standard" or "reduced". */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  taxClass?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateTaxDto extends PartialType(CreateTaxDto) {}
