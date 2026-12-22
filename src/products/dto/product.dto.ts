import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Alias } from '../../common/decorators/alias.decorator';
import { ToBoolean } from '../../common/decorators/to-boolean.decorator';
import { BulkIdsDto } from '../../common/dto/bulk-ids.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

/** Treats '' (unselected form field) as null so optional relations can be cleared. */
const EmptyToNull = () =>
  Transform(({ value }: { value: unknown }) => (value === '' ? null : value));

export const PRODUCT_STATUSES = [
  'draft',
  'active',
  'archived',
  'out-of-stock',
  'DRAFT',
  'ACTIVE',
  'ARCHIVED',
  'OUT_OF_STOCK',
];

export const PRODUCT_AVAILABILITIES = [
  'available',
  'backorder',
  'unavailable',
  'out_of_stock',
  'out-of-stock',
  'AVAILABLE',
  'BACKORDER',
  'UNAVAILABLE',
  'OUT_OF_STOCK',
];

export class ProductImageDto {
  @IsUrl({ require_tld: false })
  url!: string;

  @IsOptional()
  @IsString()
  alt?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}

export class ProductVariantDto {
  @IsString()
  name!: string;

  @IsString()
  sku!: string;

  @IsOptional()
  @IsObject()
  options?: Record<string, unknown>;

  /** Stored inside `options.size`. */
  @IsOptional()
  @IsString()
  size?: string;

  /** Stored inside `options.color`. */
  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  price?: number;

  @Alias('stockQuantity')
  @IsOptional()
  @IsInt()
  @Min(0)
  stock?: number;

  /** EAN/UPC of this option; empty clears it. */
  @EmptyToNull()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  barcode?: string | null;
}

export class CreateProductDto {
  @ApiProperty()
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @ApiProperty()
  @IsString()
  sku!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  shortDescription?: string;

  @IsOptional()
  @IsString()
  seoTitle?: string;

  @IsOptional()
  @IsString()
  seoDescription?: string;

  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  @IsOptional()
  @IsIn(PRODUCT_STATUSES)
  status?: string;

  @IsOptional()
  @IsIn(PRODUCT_AVAILABILITIES)
  availability?: string;

  @IsNumber()
  @Min(0)
  basePrice!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountPrice?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costPrice?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  taxRate?: number;

  @Alias('stockQuantity')
  @IsOptional()
  @IsInt()
  @Min(0)
  stock?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  lowStockThreshold?: number;

  @IsOptional()
  @IsBoolean()
  trackInventory?: boolean;

  /** EAN/UPC printed on the product; empty clears it. */
  @EmptyToNull()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  barcode?: string | null;

  /** Used by weight-based shipping rates. */
  @IsOptional()
  @IsInt()
  @Min(0)
  weightGrams?: number | null;

  /** Which tax rule applies in DESTINATION tax mode, e.g. "standard", "reduced". */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  taxClass?: string;

  /** `{ "de": { "name", "shortDescription", "description", "seoTitle", "seoDescription" } }`; null clears. */
  @IsOptional()
  @IsObject()
  translations?: Record<string, unknown> | null;

  @EmptyToNull()
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @EmptyToNull()
  @IsOptional()
  @IsUUID()
  subcategoryId?: string | null;

  @EmptyToNull()
  @IsOptional()
  @IsUUID()
  brandId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ProductImageDto)
  images?: ProductImageDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProductVariantDto)
  variants?: ProductVariantDto[];
}

export class UpdateProductDto extends PartialType(CreateProductDto) {}

export class ProductQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  availability?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsUUID()
  brandId?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  lowStockOnly?: boolean;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  featured?: boolean;
}

export class BulkProductIdsDto extends BulkIdsDto {}

export class BulkProductStatusDto extends BulkIdsDto {
  @IsIn(PRODUCT_STATUSES)
  status!: string;
}
