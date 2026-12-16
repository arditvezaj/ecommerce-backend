import { PartialType } from '@nestjs/swagger';
import { ToBoolean } from '../../common/decorators/to-boolean.decorator';
import {
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class PaymentMethodQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsBoolean()
  @ToBoolean()
  active?: boolean;
}

export class CreatePaymentMethodDto {
  @IsString()
  @MaxLength(200)
  name!: string;

  /** Optional: generated from name/provider when omitted. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  code?: string;

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  description?: string;

  /** Provider configuration; only returned by GET /payment-methods/:id. */
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;
}

export class UpdatePaymentMethodDto extends PartialType(
  CreatePaymentMethodDto,
) {}
