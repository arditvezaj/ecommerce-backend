import { IsIn, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class OrderQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  paymentStatus?: string;

  @IsOptional()
  @IsString()
  fulfillmentStatus?: string;
}

export class UpdateOrderStatusDto {
  @IsIn([
    'pending',
    'processing',
    'shipped',
    'delivered',
    'cancelled',
    'refunded',
    'PENDING',
    'PROCESSING',
    'SHIPPED',
    'DELIVERED',
    'CANCELLED',
    'REFUNDED',
  ])
  status!: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class OrderActionDto {
  @IsOptional()
  @IsString()
  reason?: string;
}
