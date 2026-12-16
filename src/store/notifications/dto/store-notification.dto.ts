import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class StoreNotificationQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['all', 'read', 'unread', 'true', 'false'])
  read?: string;
}

export class SetReadDto {
  @IsOptional()
  @IsBoolean()
  read?: boolean;
}
