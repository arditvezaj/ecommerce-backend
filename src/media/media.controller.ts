import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { diskStorage } from 'multer';
import { mkdirSync } from 'fs';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import type { AuthenticatedUser, RequestWithContext } from '../common/types';
import { MediaQueryDto, UploadImageDto } from './dto/media.dto';
import { MediaService } from './media.service';

const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

const storage = diskStorage({
  destination: (_req, _file, cb) => {
    const target = process.env.UPLOAD_DIR ?? 'uploads';
    const directory = `${target}/images`;
    mkdirSync(directory, { recursive: true });
    cb(null, directory);
  },
  filename: (_req, file, cb) => {
    // From the validated MIME type, never the client name: a file called
    // "x.html" would otherwise be served as a web page from our origin.
    const safeName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${IMAGE_EXTENSIONS[file.mimetype]}`;
    cb(null, safeName);
  },
});

@ApiTags('media')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get()
  @RequirePermissions('products', 'view')
  list(@Query() query: MediaQueryDto) {
    return this.media.list(query);
  }

  @Post('images')
  @RequirePermissions('products', 'create')
  @UseInterceptors(
    FileInterceptor('file', {
      storage,
      limits: { fileSize: Number(process.env.UPLOAD_MAX_BYTES ?? 5_242_880) },
      fileFilter: (_req, file, cb) => {
        if (IMAGE_EXTENSIONS[file.mimetype]) {
          cb(null, true);
        } else {
          cb(
            new BadRequestException(
              'Only JPEG, PNG, WebP, GIF or AVIF images can be uploaded.',
            ),
            false,
          );
        }
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        alt: { type: 'string' },
      },
    },
  })
  uploadImage(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadImageDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    if (!file) {
      throw new BadRequestException(
        'An image file is required (field "file").',
      );
    }
    return this.media.createImage(file, dto.alt, user.id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Get(':id')
  @RequirePermissions('products', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.media.get(id);
  }

  @Delete(':id')
  @RequirePermissions('products', 'delete')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.media.delete(id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
