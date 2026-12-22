import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../../push/push.service';
import { RegisterDeviceDto } from './dto/device.dto';
import { requestedLocale } from '../../common/i18n/request-locale';
import { err } from '../../common/i18n/translate';

@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  async register(customerId: string, dto: RegisterDeviceDto) {
    if (!this.push.isValidToken(dto.token)) {
      throw new BadRequestException(err('push.invalidToken'));
    }
    // A device that signs in to another account moves to that account.
    // Its pushes are written in the app language it registers with; the app
    // registers again when the customer switches language.
    const locale = requestedLocale();
    const device = await this.prisma.devicePushToken.upsert({
      where: { token: dto.token },
      create: { token: dto.token, platform: dto.platform, customerId, locale },
      update: {
        customerId,
        platform: dto.platform,
        ...(locale ? { locale } : {}),
      },
    });
    return { id: device.id, token: device.token, platform: device.platform };
  }

  async unregister(customerId: string, token: string) {
    await this.prisma.devicePushToken.deleteMany({
      where: { token, customerId },
    });
    return { success: true };
  }
}
