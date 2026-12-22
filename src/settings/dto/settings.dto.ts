import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { SUPPORTED_LOCALES } from '../../common/i18n/locale';
import { Alias } from '../../common/decorators/alias.decorator';

const emptyToUndefined = (_: unknown, value: unknown) =>
  value !== '' && value !== null && value !== undefined;

export class UpdateSettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  storeName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  storeDescription?: string;

  @IsOptional()
  @ValidateIf(emptyToUndefined)
  @IsUrl({ require_tld: false })
  storeLogoUrl?: string;

  @IsOptional()
  @ValidateIf(emptyToUndefined)
  @IsUrl({ require_tld: false })
  storefrontUrl?: string;

  /** ISO currency code; also accepted as `defaultCurrency`. */
  @IsOptional()
  @Alias('defaultCurrency')
  @IsString()
  @Length(3, 3)
  currency?: string;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @ValidateIf(emptyToUndefined)
  @IsEmail()
  supportEmail?: string;

  /** Empty string clears the default warehouse. */
  @IsOptional()
  @ValidateIf(emptyToUndefined)
  @IsUUID()
  defaultWarehouseId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  orderApprovalThreshold?: number;

  @IsOptional()
  @IsBoolean()
  lowStockDigestEnabled?: boolean;

  /** PRODUCT: each product's taxRate. DESTINATION: tax rules by delivery country. */
  @IsOptional()
  @IsIn(['PRODUCT', 'DESTINATION'])
  taxMode?: string;

  /** Days after delivery a return can be requested; 0 turns returns off. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  returnWindowDays?: number;

  /** Remind customers who agreed to offers about a cart left this long. */
  @IsOptional()
  @IsBoolean()
  abandonedCartEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  abandonedCartHours?: number;

  @IsOptional()
  @IsBoolean()
  loyaltyEnabled?: boolean;

  /** Points earned per whole currency unit spent on goods. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  loyaltyPointsPerUnit?: number;

  /** What one point is worth when spent. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(1000)
  loyaltyPointValue?: number;

  /** For both sides once a referred customer's first order is delivered and paid. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  referralPoints?: number;

  /** Seller address printed on invoices (multi-line). Empty string clears it. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  storeAddress?: string;

  /** Tax / business registration number printed on invoices. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  taxNumber?: string;

  /** Invoice/email language when an order has none (sq, en, de or sr). */
  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  defaultLocale?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
