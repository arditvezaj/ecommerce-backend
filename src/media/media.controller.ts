import {
  Body,
  Controller,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { mkdirSync } from 'fs';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import type { AuthenticatedUser, RequestWithContext } from '../common/types';
import { UploadImageDto } from './dto/media.dto';
import { MediaService } from './media.service';

const storage = diskStorage({
  destination: (_req, _file, cb) => {
    const target = process.env.UPLOAD_DIR ?? 'uploads';
    const directory = `${target}/images`;
    mkdirSync(directory, { recursive: true });
    cb(null, directory);
  },
  filename: (_req, file, cb) => {
    const safeName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${extname(file.originalname)}`;
    cb(null, safeName);
  },
});

@ApiTags('media')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('images')
  @RequirePermissions('products', 'create')
  @UseInterceptors(
    FileInterceptor('file', {
      storage,
      limits: { fileSize: Number(process.env.UPLOAD_MAX_BYTES ?? 5_242_880) },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        alt: { type: 'string' },
      },
    },
  })
  uploadImage(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadImageDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() _req: RequestWithContext,
  ) {
    return this.media.createImage(file, dto.alt, user.id);
  }
}
