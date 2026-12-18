import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Alias } from '../../common/decorators/alias.decorator';
import { ToBoolean } from '../../common/decorators/to-boolean.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export const ORDER_STATUSES = [
  'pending',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
] as const;

const ORDER_STATUS_INPUTS = [
  ...ORDER_STATUSES,
  ...ORDER_STATUSES.map((status) => status.toUpperCase()),
];

const toStringArray = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null || value === '') return undefined;
  const list = Array.isArray(value) ? value : String(value).split(',');
  return list.map((item) => String(item).trim()).filter(Boolean);
};

export class OrderQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  /** Multi-status filter used by the dashboard (`?statuses=a&statuses=b`). */
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsIn(ORDER_STATUS_INPUTS, { each: true })
  statuses?: string[];

  @IsOptional()
  @IsString()
  paymentStatus?: string;

  @IsOptional()
  @IsString()
  fulfillmentStatus?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  /** `true`: only orders with an open refund request (manager approvals). */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  refundRequested?: boolean;
}

export class RefundRequestDto {
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}

export class UpdateOrderStatusDto {
  @IsIn(ORDER_STATUS_INPUTS)
  status!: string;

  /** Timeline note; falls back to `internalNotes` when omitted. */
  @IsOptional()
  @Alias('internalNotes')
  @IsString()
  @MaxLength(2000)
  note?: string;

  /** Replaces the order's internal notes when supplied. */
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  internalNotes?: string;
}

export class OrderActionDto {
  @IsOptional()
  @Alias('internalNotes', 'note')
  @IsString()
  @MaxLength(2000)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  internalNotes?: string;
}
