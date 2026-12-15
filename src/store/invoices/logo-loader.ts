import { Injectable, Logger } from '@nestjs/common';
import { readFile } from 'fs/promises';
import { join, normalize, sep } from 'path';

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 3_000;
const CACHE_MS = 10 * 60_000;

const isPng = (b: Buffer) =>
  b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b[4] === 0x0d;
const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8;

/**
 * Loads the store logo for invoices: a file under the uploads folder, or a
 * remote http(s) image. Only PNG/JPEG (what pdfkit can embed) is returned;
 * anything else, or any failure, yields null so the invoice renders without it.
 */
@Injectable()
export class LogoLoader {
  private readonly logger = new Logger(LogoLoader.name);
  private readonly cache = new Map<
    string,
    { at: number; data: Buffer | null }
  >();

  async load(url: string | null | undefined): Promise<Buffer | null> {
    if (!url) return null;
    const cached = this.cache.get(url);
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.data;
    let data: Buffer | null = null;
    try {
      const raw = await this.fetch(url);
      data = raw && (isPng(raw) || isJpeg(raw)) ? raw : null;
    } catch (error) {
      this.logger.warn(
        `Invoice logo unavailable (${url}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.cache.set(url, { at: Date.now(), data });
    return data;
  }

  private async fetch(url: string): Promise<Buffer | null> {
    const prefix = process.env.UPLOAD_URL_PREFIX ?? '/uploads';
    const path = this.uploadPath(url, prefix);
    if (path !== undefined) {
      if (path === null) return null;
      const file = await readFile(path);
      return file.length <= MAX_BYTES ? file : null;
    }
    if (!/^https?:\/\//i.test(url)) return null;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'follow',
    });
    if (!response.ok) return null;
    const length = Number(response.headers.get('content-length') ?? 0);
    if (length > MAX_BYTES) return null;
    const body = Buffer.from(await response.arrayBuffer());
    return body.length <= MAX_BYTES ? body : null;
  }

  /**
   * Local file for an uploads URL (absolute on PUBLIC_BASE_URL, or relative);
   * undefined when the URL is not an upload, null when it escapes the folder.
   */
  private uploadPath(url: string, prefix: string): string | null | undefined {
    const base = process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000';
    let pathname: string;
    if (url.startsWith(prefix + '/')) pathname = url;
    else if (url.startsWith(`${base}${prefix}/`))
      pathname = url.slice(base.length);
    else return undefined;
    const root = normalize(
      join(process.cwd(), process.env.UPLOAD_DIR ?? 'uploads'),
    );
    const file = normalize(
      join(
        root,
        decodeURIComponent(pathname.slice(prefix.length).split('?')[0]),
      ),
    );
    return file.startsWith(root + sep) ? file : null;
  }
}
