import {
  Body,
  Controller,
  Delete,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../common/store.types';
import { DevicesService } from './devices.service';
import { RegisterDeviceDto } from './dto/device.dto';

@ApiTags('store-devices')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store/devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post()
  register(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: RegisterDeviceDto,
  ) {
    return this.devices.register(customer.id, dto);
  }

  @Delete(':token')
  unregister(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('token') token: string,
  ) {
    return this.devices.unregister(customer.id, token);
  }
}
