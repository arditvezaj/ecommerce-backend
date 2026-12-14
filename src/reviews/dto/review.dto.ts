import { PartialType } from '@nestjs/swagger';
import {
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class ReviewQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsUUID()
  productId?: string;
}

export class CreateReviewDto {
  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsString()
  customerName!: string;

  @IsOptional()
  @IsEmail()
  customerEmail?: string;

  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @IsString()
  title?: string;

  @IsString()
  content!: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdateReviewDto extends PartialType(CreateReviewDto) {}

export class ReviewStatusDto {
  @IsIn(['pending', 'approved', 'rejected', 'PENDING', 'APPROVED', 'REJECTED'])
  status!: string;
}

export class BulkReviewStatusDto extends ReviewStatusDto {
  @IsArray()
  @IsUUID(undefined, { each: true })
  ids!: string[];
}

export class BulkReviewIdsDto {
  @IsArray()
  @IsUUID(undefined, { each: true })
  ids!: string[];
}
