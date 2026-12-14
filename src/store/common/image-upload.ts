import { BadRequestException } from '@nestjs/common';
import { mkdirSync } from 'fs';
import { diskStorage } from 'multer';
import { randomBytes } from 'crypto';

/**
 * Raster image types accepted from mobile uploads. SVG is excluded on
 * purpose: it can carry script and is served from our own origin.
 */
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
};

export const imageUploadOptions = (folder: string) => ({
  storage: diskStorage({
    destination: (_req, _file, cb) => {
      const directory = `${process.env.UPLOAD_DIR ?? 'uploads'}/${folder}`;
      mkdirSync(directory, { recursive: true });
      cb(null, directory);
    },
    filename: (_req, file, cb) => {
      // Extension comes from the validated MIME type, never the client name.
      cb(
        null,
        `${Date.now()}-${randomBytes(8).toString('hex')}${IMAGE_EXTENSIONS[file.mimetype]}`,
      );
    },
  }),
  limits: { fileSize: Number(process.env.UPLOAD_MAX_BYTES ?? 5_242_880) },
  fileFilter: (
    _req: unknown,
    file: Express.Multer.File,
    cb: (error: Error | null, accept: boolean) => void,
  ) => {
    if (IMAGE_EXTENSIONS[file.mimetype]) cb(null, true);
    else
      cb(
        new BadRequestException(
          'Only JPEG, PNG, WebP, GIF or HEIC images are allowed.',
        ),
        false,
      );
  },
});

export const publicUploadUrl = (folder: string, filename: string) =>
  `${process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000'}${
    process.env.UPLOAD_URL_PREFIX ?? '/uploads'
  }/${folder}/${filename}`;
