import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { unlink } from 'fs/promises';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { bulkResult } from '../common/utils/bulk';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PrismaService } from '../prisma/prisma.service';
import { MediaQueryDto } from './dto/media.dto';
import { err } from '../common/i18n/translate';

const SORT_FIELDS = {
  filename: 'filename',
  size: 'size',
  mimeType: 'mimeType',
  createdAt: 'createdAt',
};

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditLogsService,
  ) {}

  async createImage(
    file: Express.Multer.File,
    alt: string | undefined,
    uploadedById: string,
    audit?: AuditLogInput,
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
    if (audit) {
      await this.audit.write({
        ...audit,
        action: 'create',
        module: 'products',
        targetId: asset.id,
        targetLabel: asset.filename,
        metadata: { entity: 'media' },
      });
    }
    return {
      id: asset.id,
      url: asset.url,
      imageUrl: asset.url,
      alt: asset.alt ?? '',
      filename: asset.filename,
      mimeType: asset.mimeType,
      size: asset.size,
      createdAt: asset.createdAt,
    };
  }

  async list(query: MediaQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.MediaAssetWhereInput = {
      mimeType: query.mimeType
        ? { startsWith: query.mimeType, mode: 'insensitive' }
        : undefined,
      OR: search ? [{ filename: search }, { alt: search }] : undefined,
    };
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.mediaAsset.findMany({
        where,
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.mediaAsset.count({ where }),
    ]);
    return collectionResponse(
      rows.map(({ path: _path, ...asset }) => ({
        ...asset,
        imageUrl: asset.url,
        alt: asset.alt ?? '',
      })),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException(err('media.notFound'));
    const { path: _path, ...rest } = asset;
    return { ...rest, imageUrl: rest.url, alt: rest.alt ?? '' };
  }

  async delete(id: string, audit: AuditLogInput) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException(err('media.notFound'));
    await this.prisma.mediaAsset.delete({ where: { id } });
    // Best-effort file removal: the record is gone even if the file is not.
    await unlink(asset.path).catch((error: unknown) =>
      this.logger.warn(
        `Could not remove ${asset.path}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
    await this.audit.write({
      ...audit,
      action: 'delete',
      module: 'products',
      targetId: id,
      targetLabel: asset.filename,
      metadata: { entity: 'media' },
    });
    return bulkResult([id], [id]);
  }
}
