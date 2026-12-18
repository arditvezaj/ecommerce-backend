import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateAddressDto, UpdateAddressDto } from './dto/address.dto';
import { err } from '../../common/i18n/translate';

@Injectable()
export class AddressesService {
  constructor(private readonly prisma: PrismaService) {}

  list(customerId: string) {
    return this.prisma.customerAddress.findMany({
      where: { customerId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async get(customerId: string, id: string) {
    const address = await this.prisma.customerAddress.findFirst({
      where: { id, customerId },
    });
    if (!address) throw new NotFoundException(err('address.notFound'));
    return address;
  }

  create(customerId: string, dto: CreateAddressDto) {
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.customerAddress.count({ where: { customerId } });
      // The first address is always the default.
      const isDefault = count === 0 || Boolean(dto.isDefault);
      if (isDefault) {
        await tx.customerAddress.updateMany({
          where: { customerId },
          data: { isDefault: false },
        });
      }
      return tx.customerAddress.create({
        data: { ...dto, customerId, isDefault },
      });
    });
  }

  async update(customerId: string, id: string, dto: UpdateAddressDto) {
    const existing = await this.get(customerId, id);
    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.customerAddress.updateMany({
          where: { customerId },
          data: { isDefault: false },
        });
      }
      return tx.customerAddress.update({
        where: { id },
        // Unsetting the only default is ignored; use another address's default instead.
        data: {
          ...dto,
          isDefault:
            dto.isDefault === false && existing.isDefault
              ? true
              : dto.isDefault,
        },
      });
    });
  }

  async setDefault(customerId: string, id: string) {
    return this.update(customerId, id, { isDefault: true });
  }

  async delete(customerId: string, id: string) {
    const existing = await this.get(customerId, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.customerAddress.delete({ where: { id } });
      if (existing.isDefault) {
        const next = await tx.customerAddress.findFirst({
          where: { customerId },
          orderBy: { createdAt: 'desc' },
        });
        if (next) {
          await tx.customerAddress.update({
            where: { id: next.id },
            data: { isDefault: true },
          });
        }
      }
    });
    return { success: true };
  }
}
