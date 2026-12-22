import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Alias } from '../../../common/decorators/alias.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class CreateStoreReviewDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  title?: string;

  @Alias('content')
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  comment!: string;

  /** URLs from POST /store/uploads/images. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUrl({ require_tld: false }, { each: true })
  images?: string[];
}

export class MyReviewsQueryDto extends PaginationQueryDto {}
