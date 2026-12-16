import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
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
}

export class MyReviewsQueryDto extends PaginationQueryDto {}
