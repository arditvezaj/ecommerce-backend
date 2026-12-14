import { PartialType } from '@nestjs/swagger';
import { ToBoolean } from '../../common/decorators/to-boolean.decorator';
import {
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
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
  name!: string;

  @IsString()
  code!: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsNumber()
  @Min(0)
  baseRate!: number;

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
