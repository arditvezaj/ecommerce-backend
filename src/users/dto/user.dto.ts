import { Expose, plainToInstance, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Alias } from '../../common/decorators/alias.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

const ACCOUNT_STATUSES = [
  'active',
  'suspended',
  'deactivated',
  'ACTIVE',
  'SUSPENDED',
  'DEACTIVATED',
];

export class UserQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Alias('accountStatus')
  @IsIn(ACCOUNT_STATUSES)
  status?: string;

  @IsOptional()
  @IsUUID()
  roleId?: string;
}

export class CreateUserDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MaxLength(200)
  name!: string;

  /** Optional: a temporary password is generated and returned once when omitted. */
  @IsOptional()
  @IsString()
  @MinLength(8)
  password?: string;

  @IsOptional()
  @IsUUID()
  roleId?: string;

  @IsOptional()
  @IsString()
  roleName?: string;

  @IsOptional()
  @Alias('accountStatus')
  @IsIn(ACCOUNT_STATUSES)
  status?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;
}

export class UpdateUserDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @IsOptional()
  @IsUUID()
  roleId?: string;

  @IsOptional()
  @IsString()
  roleName?: string;

  @IsOptional()
  @Alias('accountStatus')
  @IsIn(ACCOUNT_STATUSES)
  status?: string;

  @IsOptional()
  @IsObject()
  customPermissions?: Record<string, unknown>;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  password?: string;

  /** Required when `password` is supplied. */
  @IsOptional()
  @IsString()
  currentPassword?: string;
}

export class UpdateUserStatusDto {
  @Alias('accountStatus')
  @IsIn(ACCOUNT_STATUSES)
  status!: string;
}

export class PermissionOverrideDto {
  @IsString()
  module!: string;

  @IsString()
  action!: string;

  @IsIn(['allow', 'deny', 'ALLOW', 'DENY'])
  effect!: string;
}

export class UpdatePermissionOverridesDto {
  /** Also accepted as `customPermissions` (admin dashboard field name). */
  @Expose()
  @Transform(({ obj }: { obj: Record<string, unknown> }) => {
    const raw = obj.overrides ?? obj.customPermissions;
    return Array.isArray(raw)
      ? raw.map((item) => plainToInstance(PermissionOverrideDto, item))
      : raw;
  })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  overrides!: PermissionOverrideDto[];
}
