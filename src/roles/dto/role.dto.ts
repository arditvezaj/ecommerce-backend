import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class RoleQueryDto extends PaginationQueryDto {}

export class CreateRoleDto {
  @IsString()
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  /** Accepts `{ products: ['view'] }` or `{ products: { view: true } }`. */
  @IsOptional()
  @IsObject()
  permissions?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  system?: boolean;
}

export class UpdateRoleDto extends PartialType(CreateRoleDto) {}
