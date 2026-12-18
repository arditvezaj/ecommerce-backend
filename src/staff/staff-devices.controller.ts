import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../common/types';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { RegisterDeviceDto } from '../store/devices/dto/device.dto';
import { StaffAppGuard } from './staff-app.guard';
import { requestedLocale } from '../common/i18n/request-locale';
import { err } from '../common/i18n/translate';

/** Registers the staff app's Expo push token for staff alerts. */
@ApiTags('staff-app')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, StaffAppGuard)
@Controller('staff/devices')
export class StaffDevicesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  @Post()
  async register(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegisterDeviceDto,
  ) {
    if (!this.push.isValidToken(dto.token)) {
      throw new BadRequestException(err('push.invalidToken'));
    }
    // A phone handed to another staff member moves to that account. Alerts
    // are written in the app language it registers with.
    const locale = requestedLocale();
    const device = await this.prisma.staffDevicePushToken.upsert({
      where: { token: dto.token },
      create: {
        token: dto.token,
        platform: dto.platform,
        userId: user.id,
        locale,
      },
      update: {
        userId: user.id,
        platform: dto.platform,
        ...(locale ? { locale } : {}),
      },
    });
    return { id: device.id, token: device.token, platform: device.platform };
  }

  @Delete(':token')
  async unregister(
    @CurrentUser() user: AuthenticatedUser,
    @Param('token') token: string,
  ) {
    await this.prisma.staffDevicePushToken.deleteMany({
      where: { token, userId: user.id },
    });
    return { success: true };
  }
}
