import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
} from 'class-validator';
import { Alias } from '../../common/decorators/alias.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

const CUSTOMER_STATUSES = [
  'active',
  'suspended',
  'deactivated',
  'ACTIVE',
  'SUSPENDED',
  'DEACTIVATED',
];

export class CustomerQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Alias('accountStatus')
  @IsIn(CUSTOMER_STATUSES)
  status?: string;
}

export class UpdateCustomerDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;
}

export class AdjustPointsDto {
  /** Positive adds, negative takes away. */
  @IsInt()
  @NotEquals(0)
  @Min(-1_000_000)
  @Max(1_000_000)
  points!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  note!: string;
}

export class UpdateCustomerStatusDto {
  @Alias('accountStatus')
  @IsIn(CUSTOMER_STATUSES)
  status!: string;
}
