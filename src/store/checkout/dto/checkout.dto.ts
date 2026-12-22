import { Type } from 'class-transformer';
import { AddCartItemDto } from '../../cart/dto/cart.dto';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CheckoutAddressDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  line1!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  line2?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  city!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  region?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(56)
  country!: string;
}

export class CheckoutDto {
  @IsOptional()
  @IsUUID()
  addressId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  shippingAddress?: CheckoutAddressDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  billingAddress?: CheckoutAddressDto;

  @IsUUID()
  shippingMethodId!: string;

  @IsUUID()
  paymentMethodId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;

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

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

/** POST /store/checkout/guest: checkout without an account. */
export class GuestCheckoutDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  /** The cart kept on the device; same lines as POST /store/cart/merge. */
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AddCartItemDto)
  items!: AddCartItemDto[];

  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  shippingAddress!: CheckoutAddressDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  billingAddress?: CheckoutAddressDto;

  @IsUUID()
  shippingMethodId!: string;

  @IsUUID()
  paymentMethodId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;

  /** Gift card to pay (part of) the total with. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  giftCardCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
