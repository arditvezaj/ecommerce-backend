import * as argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import { ROLE_PERMISSION_MATRIX } from '../src/permissions/permissions.constants';

/**
 * Prepares an empty production database: built-in roles, store settings, one
 * warehouse and the first administrator (ADMIN_EMAIL, ADMIN_PASSWORD). Safe
 * to run on every deploy: whatever already exists is left as it is.
 */
async function main() {
  const prisma = new PrismaClient();
  try {
    for (const [name, permissions] of Object.entries(ROLE_PERMISSION_MATRIX)) {
      await prisma.role.upsert({
        where: { name },
        update: {},
        create: { name, system: true, permissions },
      });
    }
    const warehouse =
      (await prisma.warehouse.findFirst({ orderBy: { createdAt: 'asc' } })) ??
      (await prisma.warehouse.create({ data: { name: 'Main', code: 'MAIN' } }));
    await prisma.appSettings.upsert({
      where: { singleton: true },
      update: {},
      create: { singleton: true, defaultWarehouseId: warehouse.id },
    });

    const admins = await prisma.user.count({
      where: { role: { name: 'Administrator' } },
    });
    if (admins > 0) {
      console.log('Bootstrap: already set up.');
      return;
    }
    const email = process.env.ADMIN_EMAIL?.toLowerCase().trim();
    const password = process.env.ADMIN_PASSWORD ?? '';
    if (!email || password.length < 12) {
      throw new Error(
        'Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) to create the first administrator.',
      );
    }
    await prisma.user.create({
      data: {
        email,
        name: process.env.ADMIN_NAME?.trim() || 'Administrator',
        passwordHash: await argon2.hash(password),
        role: { connect: { name: 'Administrator' } },
      },
    });
    console.log('Bootstrap: first administrator created.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
