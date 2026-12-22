import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  SOCIAL_PROVIDERS,
  type SocialProvider,
} from '../social-identity.service';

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

  /** Agreed to offers and reminders (must be an unticked box). */
  @IsOptional()
  @IsBoolean()
  marketingOptIn?: boolean;

  /** `version` of the terms page the customer accepted. */
  @IsOptional()
  @IsInt()
  @Min(1)
  termsVersion?: number;

  /** Code of the friend who invited them. */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  referralCode?: string;
}

/** Sign in (or up) with the ID token from Google Sign-In or Sign in with Apple. */
export class SocialLoginDto {
  @IsIn(SOCIAL_PROVIDERS)
  provider!: SocialProvider;

  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  idToken!: string;

  /** The raw nonce the app used, when it used one. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  nonce?: string;

  /** Apple gives the name to the app, once; it is not in the token. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsBoolean()
  marketingOptIn?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  termsVersion?: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  referralCode?: string;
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

  @IsOptional()
  @IsBoolean()
  marketingOptIn?: boolean;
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

/** `password`, or for accounts without one a fresh `provider` + `idToken`. */
export class DeleteCustomerAccountDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  password?: string;

  @IsOptional()
  @IsIn(SOCIAL_PROVIDERS)
  provider?: SocialProvider;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  idToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  nonce?: string;
}
