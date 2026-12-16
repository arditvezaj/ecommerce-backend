import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { Alias } from '../../common/decorators/alias.decorator';
import { ToBoolean } from '../../common/decorators/to-boolean.decorator';
import { BulkIdsDto } from '../../common/dto/bulk-ids.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class NotificationQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  /** `read` | `unread` | `true` | `false` | `all`. */
  @IsOptional()
  @IsIn(['read', 'unread', 'true', 'false', 'all'])
  read?: string;

  @IsOptional()
  @IsString()
  module?: string;

  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class CreateNotificationDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  /** Also accepted as `message`. */
  @Alias('message')
  @IsString()
  @MaxLength(5000)
  body!: string;

  @IsOptional()
  @IsString()
  module?: string;

  @IsOptional()
  @IsString()
  targetId?: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsBoolean()
  read?: boolean;
}

export class UpdateNotificationDto extends PartialType(CreateNotificationDto) {}

export class SetReadDto {
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  read?: boolean;
}

export class BulkNotificationIdsDto extends BulkIdsDto {}

export class BulkReadDto extends BulkIdsDto {
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  read?: boolean;
}
