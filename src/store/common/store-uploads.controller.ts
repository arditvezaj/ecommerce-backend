import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { err } from '../../common/i18n/translate';
import { StorageService } from '../../common/storage/storage.service';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import { imageUploadOptions } from './image-upload';

/** Photos customers attach to reviews, returns and support messages. */
@ApiTags('store-uploads')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store/uploads')
export class StoreUploadsController {
  constructor(private readonly storage: StorageService) {}

  /** `{ url }`; pass it on in `images` / `photos`. */
  @Post('images')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('file', imageUploadOptions('customer')))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  async upload(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException(err('upload.imageRequired'));
    const { url } = await this.storage.store('customer', file);
    return { url };
  }
}
