import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ToBoolean } from '../common/decorators/to-boolean.decorator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';

export class GiftCardQueryDto extends PaginationQueryDto {
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  active?: boolean;
}

export class CreateGiftCardDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100_000)
  amount!: number;

  /** The code is emailed here when mail is set up. */
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  recipientEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  recipientName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;
}

export class UpdateGiftCardDto {
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;
}
