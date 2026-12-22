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
import { StorageService } from '../../common/storage/storage.service';
import { imageUploadOptions } from '../common/image-upload';
import type { AuthenticatedCustomer } from '../common/store.types';
import { CurrentCustomer } from './current-customer.decorator';
import { CustomerAuthService } from './customer-auth.service';
import {
  CustomerJwtGuard,
  OptionalCustomerJwtGuard,
} from './customer-jwt.guard';
import {
  ChangeCustomerPasswordDto,
  CustomerLoginDto,
  CustomerRefreshDto,
  DeleteCustomerAccountDto,
  ForgotPasswordDto,
  RegisterCustomerDto,
  ResetPasswordDto,
  SocialLoginDto,
  UpdateCustomerProfileDto,
  VerifyEmailDto,
} from './dto/customer-auth.dto';
import { err } from '../../common/i18n/translate';

const AUTH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };
/** Endpoints that send email: tighter, per IP. */
const EMAIL_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

@ApiTags('store-auth')
@Controller('store/auth')
export class CustomerAuthController {
  constructor(
    private readonly auth: CustomerAuthService,
    private readonly storage: StorageService,
  ) {}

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

  /**
   * `{ customer, tokens, created }`. Enabled per provider by GOOGLE_CLIENT_IDS /
   * APPLE_CLIENT_IDS (see `socialLogin` in GET /store/config).
   */
  @Post('social')
  @HttpCode(200)
  @Throttle(AUTH_THROTTLE)
  social(
    @Body() dto: SocialLoginDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.auth.socialLogin(dto, { ip, userAgent });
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

  /** Always 200 { success: true }, whether or not the email has an account. */
  @Post('forgot-password')
  @HttpCode(200)
  @Throttle(EMAIL_THROTTLE)
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto.email);
  }

  /** { email, code, newPassword } or { token, newPassword } → { customer, tokens }. */
  @Post('reset-password')
  @HttpCode(200)
  @Throttle(AUTH_THROTTLE)
  resetPassword(
    @Body() dto: ResetPasswordDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.auth.resetPassword(dto, { ip, userAgent });
  }

  /**
   * { code } with the Bearer token, or { token } from the link without one.
   * Returns { customer }.
   */
  @Post('verify-email')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(OptionalCustomerJwtGuard)
  @Throttle(AUTH_THROTTLE)
  verifyEmail(
    @Body() dto: VerifyEmailDto,
    @CurrentCustomer() customer?: AuthenticatedCustomer,
  ) {
    return this.auth.verifyEmail(dto, customer);
  }

  /** Emails a new confirmation code and link; 429 if one was sent less than a minute ago. */
  @Post('resend-verification')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(CustomerJwtGuard)
  @Throttle(EMAIL_THROTTLE)
  resendVerification(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return this.auth.resendVerification(customer.id);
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
  async uploadAvatar(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException(err('upload.imageRequired'));
    const { url } = await this.storage.store('avatars', file);
    return this.auth.updateAvatar(customer.id, url);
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
    return this.auth.deleteAccount(customer.id, dto);
  }
}
