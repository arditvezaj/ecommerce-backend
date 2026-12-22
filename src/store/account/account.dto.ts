import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class ProductRefDto {
  @IsUUID()
  productId!: string;
}

export class CreateStockAlertDto extends ProductRefDto {
  @IsOptional()
  @IsUUID()
  variantId?: string;

  @IsIn(['back_in_stock', 'price_drop'])
  type!: string;
}

export class GiftCardBalanceDto {
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  code!: string;
}

export class SupportMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  message!: string;

  /** URLs from POST /store/uploads/images. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUrl({ require_tld: false }, { each: true })
  images?: string[];
}

export class CreateTicketDto extends SupportMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  subject!: string;

  @IsOptional()
  @IsUUID()
  orderId?: string;
}

export class AcceptTermsDto {
  /** `version` of the terms page the customer saw. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}
