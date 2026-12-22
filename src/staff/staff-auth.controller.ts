import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Ip,
  Post,
  UseGuards,
} from '@nestjs/common';
import { err } from '../common/i18n/translate';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from '../auth/auth.service';
import { LoginDto } from '../auth/dto/login.dto';
import { LogoutDto } from '../auth/dto/logout.dto';
import { RefreshDto } from '../auth/dto/refresh.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../common/types';
import { isPanelOnly, StaffAppGuard } from './staff-app.guard';

const AUTH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };

/**
 * Staff sign-in for the mobile app's staff mode. Same accounts and tokens as
 * the web panel (`/auth/*`), but administrators are turned away: they work
 * in the web panel only.
 */
@ApiTags('staff-app')
@Controller('staff/auth')
export class StaffAuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @Throttle(AUTH_THROTTLE)
  async login(
    @Body() dto: LoginDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    const result = await this.auth.login(
      dto.email,
      dto.password,
      { ip, userAgent },
      dto.twoFactorCode,
    );
    return this.staffOnly(result);
  }

  @Post('refresh')
  @Throttle(AUTH_THROTTLE)
  async refresh(
    @Body() dto: RefreshDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.staffOnly(
      await this.auth.refresh(dto.refreshToken, { ip, userAgent }),
    );
  }

  @Post('logout')
  logout(@Body() dto: LogoutDto) {
    return this.auth.logout(dto.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, StaffAppGuard)
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user.id);
  }

  /** Rejects panel-only roles; revokes the session it just opened. */
  private async staffOnly<
    T extends { user: { roleName: string }; tokens: { refreshToken: string } },
  >(result: T) {
    if (isPanelOnly(result.user.roleName)) {
      await this.auth.logout(result.tokens.refreshToken);
      throw new ForbiddenException(err('auth.panelOnly'));
    }
    return result;
  }
}
