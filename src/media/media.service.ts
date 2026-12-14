import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async createImage(
    file: Express.Multer.File,
    alt: string | undefined,
    uploadedById: string,
  ) {
    const baseUrl =
      this.config.get<string>('PUBLIC_BASE_URL') ?? 'http://localhost:3000';
    const uploadUrlPrefix =
      this.config.get<string>('UPLOAD_URL_PREFIX') ?? '/uploads';
    const url = `${baseUrl}${uploadUrlPrefix}/images/${file.filename}`;
    const asset = await this.prisma.mediaAsset.create({
      data: {
        url,
        path: file.path,
        filename: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        alt,
        uploadedById,
      },
    });
    return { url: asset.url, id: asset.id, alt: asset.alt };
  }
}
