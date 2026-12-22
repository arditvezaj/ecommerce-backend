import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'admin@ag-market.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'password123' })
  @IsString()
  @MinLength(8)
  password!: string;

  /**
   * Authenticator or recovery code. Needed when login answers 401 with
   * errorKey auth.twoFactorRequired.
   */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  twoFactorCode?: string;
}
