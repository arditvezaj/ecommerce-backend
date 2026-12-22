import { PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Alias } from '../../common/decorators/alias.decorator';
import { BulkIdsDto } from '../../common/dto/bulk-ids.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export const REVIEW_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'PENDING',
  'APPROVED',
  'REJECTED',
];

const EmptyToUndefined = () =>
  Transform(({ value }: { value: unknown }) =>
    value === '' || value === 'all' ? undefined : value,
  );

export class ReviewQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @EmptyToUndefined()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;
}

export class CreateReviewDto {
  @EmptyToUndefined()
  @IsOptional()
  @IsUUID()
  productId?: string;

  @Alias('authorName')
  @IsString()
  customerName!: string;

  @EmptyToUndefined()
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

  @Alias('comment')
  @IsString()
  content!: string;

  @IsOptional()
  @IsIn(REVIEW_STATUSES)
  status?: string;
}

export class UpdateReviewDto extends PartialType(CreateReviewDto) {}

export class ReviewStatusDto {
  @IsIn(REVIEW_STATUSES)
  status!: string;
}

export class ReviewReplyDto {
  /** Public answer from the store; empty removes it. */
  @IsString()
  @MaxLength(2000)
  reply!: string;
}

export class BulkReviewStatusDto extends BulkIdsDto {
  @IsIn(REVIEW_STATUSES)
  status!: string;
}

export class BulkReviewIdsDto extends BulkIdsDto {}
