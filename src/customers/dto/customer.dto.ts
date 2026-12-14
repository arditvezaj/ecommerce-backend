import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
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

export class UpdateCustomerStatusDto {
  @Alias('accountStatus')
  @IsIn(CUSTOMER_STATUSES)
  status!: string;
}
