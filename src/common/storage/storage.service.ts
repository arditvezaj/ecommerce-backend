import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createReadStream } from 'fs';
import { err } from '../i18n/translate';
import { unlink } from 'fs/promises';

const S3_PATH = 's3://';

/**
 * Where uploaded images live. Without S3_BUCKET they stay on local disk and
 * are served from UPLOAD_URL_PREFIX, as before. With it, each upload is moved
 * to the bucket (AWS S3, Cloudflare R2, MinIO…) right after it is received.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private client?: S3Client;

  constructor(private readonly config: ConfigService) {}

  private get bucket() {
    return this.config.get<string>('S3_BUCKET') || '';
  }

  /** Stores a file multer saved to disk; returns its public URL and stored path. */
  async store(folder: string, file: Express.Multer.File) {
    const url = `${this.publicBase}/${folder}/${file.filename}`;
    if (!this.bucket) return { url, path: file.path };
    const key = `${folder}/${file.filename}`;
    try {
      await this.s3().send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: createReadStream(file.path),
          ContentLength: file.size,
          ContentType: file.mimetype,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
    } finally {
      await unlink(file.path).catch(() => undefined);
    }
    return { url, path: `${S3_PATH}${key}` };
  }

  /**
   * Customers attach photos by URL. Only our own uploads are accepted, so
   * nobody can make staff or shoppers load a page or tracker of theirs.
   */
  assertUploaded(urls: string[] = []) {
    const prefix = `${this.publicBase}/customer/`;
    if (urls.some((url) => !url.startsWith(prefix) || url.includes('..')))
      throw new BadRequestException(err('upload.imageRequired'));
    return urls;
  }

  /** Best effort: the caller's record is gone even if the file is not. */
  async remove(path: string) {
    try {
      if (path.startsWith(S3_PATH)) {
        await this.s3().send(
          new DeleteObjectCommand({
            Bucket: this.bucket,
            Key: path.slice(S3_PATH.length),
          }),
        );
      } else {
        await unlink(path);
      }
    } catch (error) {
      this.logger.warn(
        `Could not remove ${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private get publicBase() {
    if (this.bucket) {
      return (
        this.config.get<string>('S3_PUBLIC_URL') ||
        `https://${this.bucket}.s3.${this.region}.amazonaws.com`
      ).replace(/\/+$/, '');
    }
    const base =
      this.config.get<string>('PUBLIC_BASE_URL') ?? 'http://localhost:3000';
    return `${base}${this.config.get<string>('UPLOAD_URL_PREFIX') ?? '/uploads'}`;
  }

  private get region() {
    return this.config.get<string>('S3_REGION') || 'auto';
  }

  private s3() {
    if (!this.client) {
      const accessKeyId = this.config.get<string>('S3_ACCESS_KEY_ID');
      const secretAccessKey = this.config.get<string>('S3_SECRET_ACCESS_KEY');
      this.client = new S3Client({
        region: this.region,
        endpoint: this.config.get<string>('S3_ENDPOINT') || undefined,
        forcePathStyle:
          this.config.get<string>('S3_FORCE_PATH_STYLE') === 'true',
        // Otherwise the SDK's own lookup (instance role, AWS_* variables).
        credentials:
          accessKeyId && secretAccessKey
            ? { accessKeyId, secretAccessKey }
            : undefined,
      });
    }
    return this.client;
  }
}
