import { PartialType } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class NotificationQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  module?: string;

  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class CreateNotificationDto {
  @IsString()
  title!: string;

  @IsString()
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
}

export class UpdateNotificationDto extends PartialType(CreateNotificationDto) {}

export class BulkNotificationIdsDto {
  @IsArray()
  @IsUUID(undefined, { each: true })
  ids!: string[];
}
