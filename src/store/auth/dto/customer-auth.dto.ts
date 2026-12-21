import {
  IsEmail,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterCustomerDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;
}

export class CustomerLoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}

export class CustomerRefreshDto {
  @IsString()
  @MinLength(1)
  refreshToken!: string;
}

export class UpdateCustomerProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  avatarUrl?: string;
}

export class ChangeCustomerPasswordDto {
  @IsString()
  @MinLength(1)
  currentPassword!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  email!: string;
}

/**
 * Either `email` + `code` (typed from the email) or `token` (from the deep
 * link), plus the new password.
 */
export class ResetPasswordDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  /** The 6-digit code from the email. */
  @IsOptional()
  @IsString()
  @MaxLength(12)
  code?: string;

  /** The token from agmarket://reset-password?token=… */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  token?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}

/** Either `code` (needs the Bearer token) or `token` (from the deep link, no auth). */
export class VerifyEmailDto {
  @IsOptional()
  @IsString()
  @MaxLength(12)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  token?: string;
}

export class DeleteCustomerAccountDto {
  @IsString()
  @MinLength(1)
  password!: string;
}
