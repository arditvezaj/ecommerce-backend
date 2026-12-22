import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Ip,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../common/types';
import { Throttle } from '@nestjs/throttler';
import { AccountSecurityService } from './account-security.service';
import { AuthService } from './auth.service';
import {
  DisableTwoFactorDto,
  StaffForgotPasswordDto,
  StaffResetPasswordDto,
  TwoFactorCodeDto,
} from './dto/account-security.dto';
import { LoginDto } from './dto/login.dto';
import { LogoutDto } from './dto/logout.dto';
import { RefreshDto } from './dto/refresh.dto';

const AUTH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };
/** Sends email: tighter, per IP. */
const EMAIL_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly security: AccountSecurityService,
  ) {}

  @Post('login')
  @Throttle(AUTH_THROTTLE)
  login(
    @Body() dto: LoginDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.auth.login(
      dto.email,
      dto.password,
      { ip, userAgent },
      dto.twoFactorCode,
    );
  }

  /** Always { success: true }; emails a reset link to active staff accounts. */
  @Post('forgot-password')
  @HttpCode(200)
  @Throttle(EMAIL_THROTTLE)
  forgotPassword(@Body() dto: StaffForgotPasswordDto) {
    return this.security.forgotPassword(dto.email);
  }

  @Post('reset-password')
  @HttpCode(200)
  @Throttle(AUTH_THROTTLE)
  resetPassword(@Body() dto: StaffResetPasswordDto) {
    return this.security.resetPassword(dto.token, dto.password);
  }

  @Get('2fa')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  twoFactor(@CurrentUser() user: AuthenticatedUser) {
    return this.security.status(user.id);
  }

  /** { secret, otpauthUrl }: show otpauthUrl as a QR code, then call enable. */
  @Post('2fa/setup')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  setupTwoFactor(@CurrentUser() user: AuthenticatedUser) {
    return this.security.setup(user.id);
  }

  /** { enabled, recoveryCodes }: the codes are shown only once. */
  @Post('2fa/enable')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle(AUTH_THROTTLE)
  enableTwoFactor(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TwoFactorCodeDto,
  ) {
    return this.security.enable(user.id, dto.code);
  }

  @Post('2fa/disable')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle(AUTH_THROTTLE)
  disableTwoFactor(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DisableTwoFactorDto,
  ) {
    return this.security.disable(user.id, dto.password, dto.code);
  }

  @Post('refresh')
  refresh(
    @Body() dto: RefreshDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.auth.refresh(dto.refreshToken, { ip, userAgent });
  }

  @Post('logout')
  logout(@Body() dto: LogoutDto) {
    return this.auth.logout(dto.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user.id);
  }
}
