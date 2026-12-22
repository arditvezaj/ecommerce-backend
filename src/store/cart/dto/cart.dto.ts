import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CartQuoteQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;

  @IsOptional()
  @IsUUID()
  shippingMethodId?: string;

  /** Delivery country and city, for zone rates and destination tax. */
  @IsOptional()
  @IsString()
  @MaxLength(56)
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  /** Gift card to pay (part of) the total with. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  giftCardCode?: string;

  /** Loyalty points to spend. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  loyaltyPoints?: number;
}

export class AddCartItemDto {
  @IsUUID()
  productId!: string;

  @IsOptional()
  @IsUUID()
  variantId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity: number = 1;
}

export class UpdateCartItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;
}

export class MergeCartDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AddCartItemDto)
  items!: AddCartItemDto[];
}

export class ValidateCouponDto {
  @IsString()
  @MaxLength(64)
  code!: string;
}

/** POST /store/cart/quote: prices a guest cart kept on the device. */
export class CartQuoteDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AddCartItemDto)
  items!: AddCartItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;

  @IsOptional()
  @IsUUID()
  shippingMethodId?: string;

  /** Delivery country and city, for zone rates and destination tax. */
  @IsOptional()
  @IsString()
  @MaxLength(56)
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  /** Gift card to pay (part of) the total with. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  giftCardCode?: string;
}

/** The quote options in a request, as PricingService takes them. */
export const quoteOptions = (
  dto: CartQuoteQueryDto | Omit<CartQuoteDto, 'items'>,
) => ({
  couponCode: dto.couponCode,
  shippingMethodId: dto.shippingMethodId,
  destination: dto.country
    ? { country: dto.country, city: dto.city }
    : undefined,
  giftCardCode: dto.giftCardCode,
  loyaltyPoints: 'loyaltyPoints' in dto ? dto.loyaltyPoints : undefined,
});
