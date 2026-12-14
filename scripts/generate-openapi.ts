import { writeFileSync } from 'fs';
import { mkdir } from 'fs/promises';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { createSwaggerDocument } from '../src/swagger';

async function main() {
  process.env.SKIP_PRISMA_CONNECT = 'true';
  process.env.DATABASE_URL ??=
    'postgresql://ecommerce:ecommerce@localhost:5432/ecommerce_admin?schema=public';

  const app = await NestFactory.create(AppModule, { logger: false });
  const document = createSwaggerDocument(app);

  await mkdir('docs', { recursive: true });
  writeFileSync('docs/openapi.json', JSON.stringify(document, null, 2));
  await app.close();
}

void main();
