import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AddCartItemDto } from '../../store/cart/dto/cart.dto';
import { CheckoutAddressDto } from '../../store/checkout/dto/checkout.dto';

export class OrderItemQuantityDto {
  @IsUUID()
  orderItemId!: string;

  @IsInt()
  @Min(1)
  @Max(999)
  quantity!: number;
}

export class MarkPaidDto {
  /** Receipt number or bank transfer reference. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class ApproveOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class AssignOrderDto {
  /** Null takes the order off whoever has it. */
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  userId!: string | null;
}

export class CreateRefundDto {
  /** Refund these units at what was paid for them (discount and tax included). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OrderItemQuantityDto)
  items?: OrderItemQuantityDto[];

  /** Exact amount instead of the calculated one, e.g. a goodwill refund. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number;

  /** Adds the shipping fee to the calculated amount. */
  @IsOptional()
  @IsBoolean()
  includeShipping?: boolean;

  /** Put the refunded units back in stock (default true). */
  @IsOptional()
  @IsBoolean()
  restock?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class CreateShipmentDto {
  /** Leave out to ship everything that is left. */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OrderItemQuantityDto)
  items?: OrderItemQuantityDto[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  carrier?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  trackingNumber?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(500)
  trackingUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class UpdateShipmentDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  carrier?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  trackingNumber?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(500)
  trackingUrl?: string;

  @IsOptional()
  @IsIn(['shipped', 'delivered', 'failed'])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

/** An order taken by staff (phone, counter), paid offline. */
export class StaffOrderDto {
  /** An existing customer; otherwise fill in name and contact. */
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ValidateIf((dto: StaffOrderDto) => !dto.customerId)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AddCartItemDto)
  items!: AddCartItemDto[];

  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  shippingAddress!: CheckoutAddressDto;

  @IsUUID()
  shippingMethodId!: string;

  /** Must be an offline method; card payment needs the customer's own app. */
  @IsUUID()
  paymentMethodId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class EditOrderDto {
  /** The complete new list of lines. */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AddCartItemDto)
  items?: AddCartItemDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  shippingAddress?: CheckoutAddressDto;

  @IsOptional()
  @IsUUID()
  shippingMethodId?: string;
}

export const RETURN_REASONS = [
  'damaged',
  'wrong_item',
  'not_as_described',
  'changed_mind',
  'other',
] as const;

export class CreateReturnDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OrderItemQuantityDto)
  items!: OrderItemQuantityDto[];

  @IsIn(RETURN_REASONS)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;

  /** URLs from POST /store/uploads/images. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsUrl({ require_tld: false }, { each: true })
  photos?: string[];
}

export class ReturnQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([
    'requested',
    'approved',
    'rejected',
    'received',
    'refunded',
    'cancelled',
  ])
  status?: string;

  @IsOptional()
  @IsUUID()
  orderId?: string;
}

export class ReturnDecisionDto {
  /** Shown to the customer: where to send it, or why it was declined. */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class ReceiveReturnDto {
  /** False when the goods can't be sold again. */
  @IsOptional()
  @IsBoolean()
  restock?: boolean;
}

export class RefundReturnDto {
  /** Different from the calculated amount, e.g. minus wear. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number;

  @IsOptional()
  @IsBoolean()
  includeShipping?: boolean;
}
