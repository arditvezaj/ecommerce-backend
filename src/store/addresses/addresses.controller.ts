import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../common/store.types';
import { AddressesService } from './addresses.service';
import { CreateAddressDto, UpdateAddressDto } from './dto/address.dto';

@ApiTags('store-addresses')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store/addresses')
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  @Get()
  list(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.addresses.list(customer.id);
  }

  @Post()
  create(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: CreateAddressDto,
  ) {
    return this.addresses.create(customer.id, dto);
  }

  @Get(':id')
  get(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.addresses.get(customer.id, id);
  }

  @Patch(':id')
  update(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.addresses.update(customer.id, id, dto);
  }

  @Patch(':id/default')
  setDefault(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.addresses.setDefault(customer.id, id);
  }

  @Delete(':id')
  delete(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.addresses.delete(customer.id, id);
  }
}
