import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Ip,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { imageUploadOptions, publicUploadUrl } from '../common/image-upload';
import type { AuthenticatedCustomer } from '../common/store.types';
import { CurrentCustomer } from './current-customer.decorator';
import { CustomerAuthService } from './customer-auth.service';
import { CustomerJwtGuard } from './customer-jwt.guard';
import {
  ChangeCustomerPasswordDto,
  CustomerLoginDto,
  CustomerRefreshDto,
  DeleteCustomerAccountDto,
  RegisterCustomerDto,
  UpdateCustomerProfileDto,
} from './dto/customer-auth.dto';
import { err } from '../../common/i18n/translate';

const AUTH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('store-auth')
@Controller('store/auth')
export class CustomerAuthController {
  constructor(private readonly auth: CustomerAuthService) {}

  @Post('register')
  @Throttle(AUTH_THROTTLE)
  register(
    @Body() dto: RegisterCustomerDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.auth.register(dto, { ip, userAgent });
  }

  @Post('login')
  @HttpCode(200)
  @Throttle(AUTH_THROTTLE)
  login(
    @Body() dto: CustomerLoginDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.auth.login(dto.email, dto.password, { ip, userAgent });
  }

  @Post('refresh')
  @HttpCode(200)
  @Throttle(AUTH_THROTTLE)
  refresh(
    @Body() dto: CustomerRefreshDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.auth.refresh(dto.refreshToken, { ip, userAgent });
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Body() dto: CustomerRefreshDto) {
    return this.auth.logout(dto.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(CustomerJwtGuard)
  me(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.auth.me(customer.id);
  }

  @Patch('me')
  @ApiBearerAuth()
  @UseGuards(CustomerJwtGuard)
  updateProfile(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: UpdateCustomerProfileDto,
  ) {
    return this.auth.updateProfile(customer.id, dto);
  }

  @Post('me/avatar')
  @ApiBearerAuth()
  @UseGuards(CustomerJwtGuard)
  @UseInterceptors(FileInterceptor('file', imageUploadOptions('avatars')))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  uploadAvatar(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException(err('upload.imageRequired'));
    return this.auth.updateAvatar(
      customer.id,
      publicUploadUrl('avatars', file.filename),
    );
  }

  @Post('change-password')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(CustomerJwtGuard)
  @Throttle(AUTH_THROTTLE)
  changePassword(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: ChangeCustomerPasswordDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.auth.changePassword(customer.id, dto, { ip, userAgent });
  }

  @Delete('me')
  @ApiBearerAuth()
  @UseGuards(CustomerJwtGuard)
  @Throttle(AUTH_THROTTLE)
  deleteAccount(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() dto: DeleteCustomerAccountDto,
  ) {
    return this.auth.deleteAccount(customer.id, dto.password);
  }
}
