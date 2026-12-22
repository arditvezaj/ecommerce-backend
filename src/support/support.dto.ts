import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';

const STATUSES = ['open', 'waiting_customer', 'closed'];

export class TicketQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(STATUSES)
  status?: string;

  @IsOptional()
  @IsUUID()
  assignedToId?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;
}

export class TicketReplyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  message!: string;
}

export class UpdateTicketDto {
  @IsOptional()
  @IsIn(STATUSES)
  status?: string;

  /** Null unassigns. */
  @IsOptional()
  @IsUUID()
  assignedToId?: string | null;
}
