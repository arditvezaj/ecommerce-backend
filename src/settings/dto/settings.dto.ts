import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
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
