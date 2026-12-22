import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ShippingRateDto {
  @IsUUID()
  shippingMethodId!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price!: number;

  /** Applies from this parcel weight… */
  @IsOptional()
  @IsInt()
  @Min(0)
  minWeightGrams?: number;

  /** …up to but not including this one; null = no limit. */
  @IsOptional()
  @IsInt()
  @Min(1)
  maxWeightGrams?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  estimatedDays?: string | null;
}

export class CreateShippingZoneDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  /** ISO codes ("XK") or country names; stored as codes. */
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(250)
  @IsString({ each: true })
  @MaxLength(56, { each: true })
  countries!: string[];

  /** Empty = the whole country. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  cities?: string[];

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  /** The complete list of rates; replaces the current ones. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ShippingRateDto)
  rates?: ShippingRateDto[];
}

export class UpdateShippingZoneDto extends PartialType(CreateShippingZoneDto) {}
