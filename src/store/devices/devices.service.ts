import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../../push/push.service';
import { RegisterDeviceDto } from './dto/device.dto';

@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  async register(customerId: string, dto: RegisterDeviceDto) {
    if (!this.push.isValidToken(dto.token)) {
      throw new BadRequestException('token must be an Expo push token.');
    }
    // A device that signs in to another account moves to that account.
    const device = await this.prisma.devicePushToken.upsert({
      where: { token: dto.token },
      create: { token: dto.token, platform: dto.platform, customerId },
      update: { customerId, platform: dto.platform },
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
