import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class StaffForgotPasswordDto {
  @IsEmail()
  email!: string;
}

export class StaffResetPasswordDto {
  /** From the emailed link: DASHBOARD_URL/reset-password?token=… */
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  token!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}

export class TwoFactorCodeDto {
  /** 6 digits from the authenticator app. */
  @IsString()
  @MaxLength(20)
  code!: string;
}

export class DisableTwoFactorDto {
  @IsString()
  @MinLength(1)
  password!: string;

  /** Authenticator or recovery code. */
  @IsString()
  @MaxLength(20)
  code!: string;
}
