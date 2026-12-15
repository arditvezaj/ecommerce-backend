import { PrismaClient } from '@prisma/client';
import { PROMOTIONS } from './seed-data';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Upserts the mobile app's home-screen promotions. Part of the main seed, and
 * safe to run on its own against an existing database:
 *   npx ts-node prisma/seed-promotions.ts
 */
export async function seedPromotions(prisma: PrismaClient, now = Date.now()) {
  for (const [index, promo] of PROMOTIONS.entries()) {
    const data = {
      title: promo.title,
      subtitle: promo.subtitle,
      badge: promo.badge,
      ctaLabel: promo.ctaLabel,
      translations: promo.translations,
      theme: promo.theme,
      imageUrl:
        'imageSeed' in promo
          ? `https://picsum.photos/seed/${promo.imageSeed}/600/600`
          : null,
      couponCode: 'couponCode' in promo ? promo.couponCode : null,
      linkType: promo.linkType,
      linkValue: 'linkValue' in promo ? promo.linkValue : null,
      displayOrder: index,
      active: true,
      startsAt:
        'startsInDays' in promo
          ? new Date(now + promo.startsInDays * DAY)
          : null,
      endsAt:
        'endsInDays' in promo ? new Date(now + promo.endsInDays * DAY) : null,
    };
    await prisma.promotion.upsert({
      where: { slug: promo.slug },
      update: data,
      create: { slug: promo.slug, ...data },
    });
  }
  return PROMOTIONS.length;
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedPromotions(prisma)
    .then((count) => console.log(`Seeded ${count} promotions.`))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
