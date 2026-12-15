import * as argon2 from 'argon2';
import { Prisma, PrismaClient, type User, type UserStatus, type Warehouse } from '@prisma/client';
import { ROLE_PERMISSION_MATRIX } from '../src/permissions/permissions.constants';
import {
  BRANDS,
  CATEGORIES,
  CITIES,
  COMPANY,
  COUPONS,
  FIRST_NAMES,
  INTERNAL_NOTES,
  LAST_NAMES,
  ORDER_NOTES,
  PAYMENT_METHODS,
  PRODUCTS,
  REVIEW_TEMPLATES,
  SHIPPING_METHODS,
  SPAM_REVIEWS,
  STAFF,
  TAX_RULES,
  WAREHOUSES,
  type ProductDef,
} from './seed-data';
import { seedPromotions } from './seed-promotions';

/**
 * Seeds a complete demo company (Northwind Outfitters).
 *
 * Reference data (roles, staff, catalog, customers, settings) is upserted on
 * every run. Transactional history (orders, stock movements, reviews, carts,
 * notifications, audit trail) is generated once: the run is skipped when
 * order ORD-1002 already exists, so `docker compose up` can re-seed safely.
 * Delete the orders (or reset the database) to regenerate the history.
 *
 * Logins (password123): admin@, manager@, worker@, customer@example.test.
 */

const prisma = new PrismaClient();

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const NOW = Date.now();
const HISTORY_DAYS = 150;
const HISTORY_MARKER = 'ORD-1002';

// ---------------------------------------------------------------- helpers

/** Deterministic PRNG so every fresh database gets the same shape of data. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261215);
const chance = (p: number) => rand() < p;
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)];
function weighted<T>(items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let roll = rand() * total;
  for (const item of items) {
    roll -= weight(item);
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}
const money = (value: number) => Math.round(value * 100) / 100;
const daysAgo = (days: number) => new Date(NOW - days * DAY);
const ascii = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
const slugify = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
const image = (seed: string, w = 800, h = 800) =>
  `https://picsum.photos/seed/${seed}/${w}/${h}`;

// ----------------------------------------------------------- reference data

async function seedRoles() {
  const roles = await Promise.all(
    Object.entries(ROLE_PERMISSION_MATRIX).map(([name, permissions]) =>
      prisma.role.upsert({
        where: { name },
        update: { permissions, system: true },
        create: { name, system: true, description: `${name} system role`, permissions },
      }),
    ),
  );
  return Object.fromEntries(roles.map((role) => [role.name, role]));
}

async function seedStaff(roleByName: Record<string, { id: string }>, passwordHash: string) {
  const users: User[] = [];
  for (const [index, member] of STAFF.entries()) {
    const status: UserStatus = 'status' in member ? member.status : 'ACTIVE';
    const data = {
      name: member.name,
      phone: 'phone' in member ? member.phone : null,
      passwordHash,
      roleId: roleByName[member.role].id,
      status,
      avatarUrl: `https://i.pravatar.cc/200?u=${encodeURIComponent(member.email)}`,
      lastLoginAt: status === 'ACTIVE' ? new Date(NOW - int(1, 72) * HOUR) : daysAgo(int(30, 90)),
    };
    users.push(
      await prisma.user.upsert({
        where: { email: member.email },
        update: data,
        create: { email: member.email, ...data, createdAt: daysAgo(400 - index * 20) },
      }),
    );
  }
  return users;
}

async function seedWarehouses() {
  const warehouses: Warehouse[] = [];
  for (const warehouse of WAREHOUSES) {
    warehouses.push(
      await prisma.warehouse.upsert({
        where: { code: warehouse.code },
        update: { name: warehouse.name, address: warehouse.address, active: warehouse.active },
        create: { ...warehouse },
      }),
    );
  }
  return Object.fromEntries(warehouses.map((w) => [w.code, w]));
}

async function seedCategories() {
  const bySlug: Record<string, { id: string; name: string }> = {};
  for (const [index, parent] of CATEGORIES.entries()) {
    const parentData = {
      name: parent.name,
      description: parent.description,
      imageUrl: image(`cat-${parent.slug}`, 600, 400),
      active: true,
      displayOrder: index + 1,
    };
    const parentRow = await prisma.category.upsert({
      where: { slug: parent.slug },
      update: parentData,
      create: { slug: parent.slug, ...parentData },
    });
    bySlug[parent.slug] = parentRow;
    for (const [childIndex, child] of parent.children.entries()) {
      const childData = {
        name: child.name,
        description: `${child.name} from ${parent.name}.`,
        imageUrl: image(`cat-${child.slug}`, 600, 400),
        active: child.active ?? true,
        displayOrder: childIndex + 1,
        parentId: parentRow.id,
      };
      bySlug[child.slug] = await prisma.category.upsert({
        where: { slug: child.slug },
        update: childData,
        create: { slug: child.slug, ...childData },
      });
    }
  }
  return bySlug;
}

async function seedBrands() {
  const bySlug: Record<string, { id: string; name: string }> = {};
  for (const [index, brand] of BRANDS.entries()) {
    const data = {
      name: brand.name,
      description: brand.description,
      logoUrl: `https://placehold.co/240x240/1f2937/ffffff/png?text=${encodeURIComponent(brand.name)}`,
      active: 'active' in brand ? brand.active : true,
      displayOrder: index + 1,
    };
    bySlug[brand.slug] = await prisma.brand.upsert({
      where: { slug: brand.slug },
      update: data,
      create: { slug: brand.slug, ...data },
    });
  }
  return bySlug;
}

interface SeededVariant {
  id: string;
  sku: string;
  name: string;
}
interface SeededProduct {
  id: string;
  def: ProductDef;
  unitPrice: number;
  variants: SeededVariant[];
}

async function seedProducts(
  categories: Record<string, { id: string; name: string }>,
  brands: Record<string, { id: string }>,
) {
  const seeded: SeededProduct[] = [];
  for (const [index, def] of PRODUCTS.entries()) {
    const slug = slugify(def.name);
    const category = categories[def.category];
    const isChild = CATEGORIES.every((parent) => parent.slug !== def.category);
    const data = {
      name: def.name,
      slug,
      description: `${def.blurb}\n\nDesigned and tested by ${BRANDS.find((b) => b.slug === def.brand)?.name}. Free returns within 30 days.`,
      shortDescription: def.blurb,
      seoTitle: `${def.name} | ${COMPANY.storeName}`,
      seoDescription: def.blurb,
      featured: def.featured ?? false,
      taxRate: 20,
      lowStockThreshold: def.lowStockThreshold ?? 5,
      status: def.status ?? 'ACTIVE',
      availability: def.availability ?? 'AVAILABLE',
      basePrice: def.price,
      costPrice: def.cost,
      discountPrice: def.discount ?? null,
      trackInventory: def.trackInventory ?? true,
      categoryId: category.id,
      subcategoryId: isChild ? category.id : null,
      brandId: brands[def.brand].id,
    } satisfies Prisma.ProductUncheckedUpdateInput;
    const product = await prisma.product.upsert({
      where: { sku: def.sku },
      update: data,
      create: { sku: def.sku, ...data, createdAt: daysAgo(HISTORY_DAYS + 30 - index) },
    });

    // Real placeholder photos instead of dead example.test links.
    const hasPhotos = await prisma.productImage.count({
      where: { productId: product.id, url: { startsWith: 'https://picsum.photos' } },
    });
    if (!hasPhotos) {
      await prisma.productImage.deleteMany({ where: { productId: product.id } });
      await prisma.productImage.createMany({
        data: [0, 1, 2].map((position) => ({
          productId: product.id,
          url: image(`${def.sku.toLowerCase()}-${position}`),
          alt: position === 0 ? def.name : `${def.name} detail ${position}`,
          position,
        })),
      });
    }

    const variants: SeededVariant[] = [];
    const sizes = def.sizes ?? [null];
    const colors = def.colors ?? [null];
    if (def.sizes || def.colors) {
      for (const color of colors) {
        for (const size of sizes) {
          const parts = [color, size].filter(Boolean) as string[];
          const sku = `${def.sku}-${parts.map((p) => slugify(p).toUpperCase()).join('-')}`;
          const options: Record<string, string> = {};
          if (size) options.size = size;
          if (color) options.color = color;
          // Larger sizes of footwear/apparel carry a small premium.
          const price = size === 'XL' || size === 'Long' ? money((def.discount ?? def.price) + 5) : null;
          const variant = await prisma.productVariant.upsert({
            where: { sku },
            update: { name: parts.join(' / '), options, price },
            create: { productId: product.id, sku, name: parts.join(' / '), options, price },
          });
          variants.push(variant);
        }
      }
    }
    seeded.push({ id: product.id, def, unitPrice: def.discount ?? def.price, variants });
  }
  return seeded;
}

interface SeededCustomer {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
  /** Relative order frequency (a few loyal customers drive many orders). */
  loyalty: number;
  address: Record<string, string | null>;
  city: (typeof CITIES)[number];
}

async function seedCustomers(passwordHash: string) {
  const customers: SeededCustomer[] = [];
  const total = 90;
  const used = new Set<string>();
  for (let index = 0; index < total; index += 1) {
    const demo = index === 0;
    let first = pick(FIRST_NAMES);
    let last = pick(LAST_NAMES);
    while (used.has(`${first} ${last}`)) {
      first = pick(FIRST_NAMES);
      last = pick(LAST_NAMES);
    }
    used.add(`${first} ${last}`);
    const name = demo ? 'Example Customer' : `${first} ${last}`;
    const email = demo ? 'customer@example.test' : `${ascii(first)}.${ascii(last)}@example.test`;
    const city = demo ? CITIES[0] : weighted(CITIES, (c) => c.weight);
    const status = demo ? 'ACTIVE' : index % 31 === 7 ? 'SUSPENDED' : index % 43 === 11 ? 'DEACTIVATED' : 'ACTIVE';
    const createdAt = demo ? daysAgo(HISTORY_DAYS + 20) : daysAgo(int(1, HISTORY_DAYS + 60));
    const phone = chance(0.7) || demo ? `${city.phone} ${int(100, 999)} ${int(1000, 9999)}` : null;
    // ~15% are imported/guest-converted accounts without an app password.
    const hasPassword = demo || chance(0.85);
    const customer = await prisma.customer.upsert({
      where: { email },
      update: demo ? { passwordHash, status: 'ACTIVE', createdAt } : {},
      create: {
        email,
        name,
        phone,
        status,
        passwordHash: hasPassword ? passwordHash : null,
        avatarUrl: chance(0.6) ? `https://i.pravatar.cc/200?u=${email}` : null,
        createdAt,
      },
    });

    const address = demo
      ? { label: 'Home', name, phone, line1: 'Andrássy út 1', line2: null, city: 'Budapest', region: 'Budapest', postalCode: '1061', country: 'HU' }
      : {
          label: 'Home',
          name,
          phone,
          line1: `${pick(city.streets)} ${int(1, 140)}`,
          line2: chance(0.3) ? `${int(1, 6)}. emelet ${int(1, 20)}` : null,
          city: city.city,
          region: city.region,
          postalCode: pick(city.postal),
          country: city.country,
        };
    const existing = await prisma.customerAddress.count({ where: { customerId: customer.id } });
    if (!existing) {
      await prisma.customerAddress.create({
        data: { customerId: customer.id, ...address, isDefault: true },
      });
      if (demo || chance(0.25)) {
        await prisma.customerAddress.create({
          data: {
            customerId: customer.id,
            label: 'Work',
            name,
            phone,
            line1: demo ? 'Váci utca 12' : `${pick(city.streets)} ${int(1, 140)}`,
            city: city.city,
            region: city.region,
            postalCode: pick(city.postal),
            country: city.country,
            isDefault: false,
          },
        });
      }
    }
    customers.push({
      id: customer.id,
      name: customer.name,
      email,
      createdAt: customer.createdAt,
      loyalty: demo ? 4 : index < 8 ? 6 : chance(0.3) ? 0.2 : 1,
      address,
      city,
    });
  }
  return customers;
}

async function seedCommerceConfig() {
  for (const coupon of COUPONS) {
    const data = {
      name: coupon.name,
      description: coupon.description,
      type: coupon.type,
      value: coupon.value,
      minimumOrderValue: 'minimumOrderValue' in coupon ? coupon.minimumOrderValue : null,
      active: 'active' in coupon ? coupon.active : true,
      startsAt: 'startsInDays' in coupon ? new Date(NOW + coupon.startsInDays * DAY) : null,
      endsAt: 'endsInDays' in coupon ? new Date(NOW + coupon.endsInDays * DAY) : null,
      usageLimit: 'usageLimit' in coupon ? coupon.usageLimit : null,
    };
    await prisma.coupon.upsert({
      where: { code: coupon.code },
      update: data,
      create: { code: coupon.code, ...data },
    });
  }
  for (const rule of TAX_RULES) {
    const data = { name: rule.name, rate: rule.rate, country: rule.country, region: rule.region, active: 'active' in rule ? rule.active : true };
    await prisma.taxRule.upsert({ where: { code: rule.code }, update: data, create: { code: rule.code, ...data } });
  }
  const shipping: Record<string, { id: string }> = {};
  for (const method of SHIPPING_METHODS) {
    const data = {
      name: method.name,
      baseRate: method.baseRate,
      estimatedDays: method.estimatedDays,
      description: method.description,
      rules: method.rules,
      active: 'active' in method ? method.active : true,
    };
    shipping[method.code] = await prisma.shippingMethod.upsert({
      where: { code: method.code },
      update: data,
      create: { code: method.code, ...data },
    });
  }
  const payments: Record<string, { id: string }> = {};
  for (const method of PAYMENT_METHODS) {
    const data = {
      name: method.name,
      provider: method.provider,
      description: method.description,
      active: 'active' in method ? method.active : true,
      config: method.provider === 'stripe' ? { mode: 'test', publishableKey: 'pk_test_demo' } : {},
    };
    payments[method.code] = await prisma.paymentMethod.upsert({
      where: { code: method.code },
      update: data,
      create: { code: method.code, ...data },
    });
  }
  return { shipping, payments };
}

// ------------------------------------------------------ transactional history

type OrderStatus = 'PENDING' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'REFUNDED';

interface StockEvent {
  at: number;
  delta: number;
  type: 'SALE' | 'RETURN' | 'RESTOCK' | 'ADJUSTMENT';
  reason: string;
  note?: string;
  actorId?: string | null;
}

interface PlannedLine {
  product: SeededProduct;
  variant: SeededVariant | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

function dailyRate(ageDays: number) {
  const date = new Date(NOW - ageDays * DAY);
  const growth = 1 + 0.8 * (1 - ageDays / HISTORY_DAYS);
  const weekend = [0, 6].includes(date.getUTCDay()) ? 1.35 : 1;
  const blackFriday = ageDays >= 15 && ageDays <= 19 ? 3 : 1;
  const holidays = ageDays < 10 ? 1.5 : 1;
  return 1.8 * growth * weekend * blackFriday * holidays;
}

function statusForAge(ageHours: number): OrderStatus {
  if (ageHours < 12) return chance(0.8) ? 'PENDING' : 'PROCESSING';
  if (ageHours < 48) return weighted(['PROCESSING', 'PENDING', 'CANCELLED'] as const, (s) => ({ PROCESSING: 55, PENDING: 40, CANCELLED: 5 })[s]);
  if (ageHours < 120) return weighted(['SHIPPED', 'PROCESSING', 'DELIVERED', 'CANCELLED'] as const, (s) => ({ SHIPPED: 60, PROCESSING: 15, DELIVERED: 22, CANCELLED: 3 })[s]);
  return weighted(['DELIVERED', 'CANCELLED', 'REFUNDED', 'SHIPPED'] as const, (s) => ({ DELIVERED: 88, CANCELLED: 6, REFUNDED: 4, SHIPPED: 2 })[s]);
}

async function seedHistory(ctx: {
  users: Awaited<ReturnType<typeof seedStaff>>;
  warehouses: Awaited<ReturnType<typeof seedWarehouses>>;
  products: SeededProduct[];
  customers: SeededCustomer[];
  shipping: Record<string, { id: string }>;
  payments: Record<string, { id: string }>;
}) {
  const { users, warehouses, products, customers, shipping, payments } = ctx;
  const activeStaff = users.filter((u) => u.status === 'ACTIVE');
  const managers = users.filter((u) => ['admin@example.test', 'manager@example.test', 'eszter.kovacs@example.test', 'daniel.weber@example.test', 'lena.horvath@example.test'].includes(u.email));
  const workers = users.filter((u) => ['worker@example.test', 'marco.rossi@example.test', 'anna.nagy@example.test', 'tomas.novak@example.test', 'sofia.berg@example.test'].includes(u.email));
  const main = warehouses.MAIN;

  // Start from a clean stock ledger for the demo catalog (older seeds left a
  // product-level row for the hoodie that no longer matches its variants).
  const productIds = products.map((p) => p.id);
  const variantIds = products.flatMap((p) => p.variants.map((v) => v.id));
  await prisma.stockMovement.deleteMany({
    where: { OR: [{ productId: { in: productIds } }, { variantId: { in: variantIds } }] },
  });
  await prisma.inventoryItem.deleteMany({
    where: { OR: [{ productId: { in: productIds } }, { variantId: { in: variantIds } }] },
  });

  const sellable = products.filter((p) => p.def.status === undefined || p.def.status === 'ACTIVE');
  const archived = products.filter((p) => p.def.status === 'ARCHIVED');
  const stockEvents = new Map<string, StockEvent[]>();
  const pushStock = (key: string, event: StockEvent) => {
    const list = stockEvents.get(key) ?? [];
    list.push(event);
    stockEvents.set(key, list);
  };

  const ordersPerCustomer = new Map<string, number>();
  const deliveredLines: Array<{ customer: SeededCustomer | null; guestName?: string; product: SeededProduct; deliveredAt: number }> = [];
  const notifications: Prisma.NotificationCreateManyInput[] = [];
  const audit: Prisma.AuditLogCreateManyInput[] = [];
  const couponUsage = new Map<string, number>();
  let sequence = 1002;
  let created = 0;

  for (let ageDays = HISTORY_DAYS; ageDays >= 0; ageDays -= 1) {
    const rate = dailyRate(ageDays);
    const count = Math.floor(rate + rand() * 1.2);
    const dayTimes = Array.from({ length: count }, () => {
      const dayStart = new Date(NOW - ageDays * DAY);
      dayStart.setUTCHours(0, 0, 0, 0);
      return dayStart.getTime() + int(6 * 60, 22 * 60) * 60 * 1000 + int(0, 59) * 1000;
    })
      .filter((t) => t < NOW - 5 * 60 * 1000)
      .sort((a, b) => a - b);

    for (const placedAt of dayTimes) {
      const ageHours = (NOW - placedAt) / HOUR;
      const eligible = customers.filter((c) => c.createdAt.getTime() < placedAt);
      const guest = chance(0.07) || eligible.length === 0;
      const customer = guest ? null : weighted(eligible, (c) => c.loyalty);
      const city = customer?.city ?? weighted(CITIES, (c) => c.weight);
      const guestName = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
      const address = customer
        ? customer.address
        : { name: guestName, phone: null, line1: `${pick(city.streets)} ${int(1, 140)}`, line2: null, city: city.city, region: city.region, postalCode: pick(city.postal), country: city.country };

      // Lines
      const pool = ageDays > 100 ? [...sellable, ...archived] : sellable;
      const lineCount = weighted([1, 2, 3, 4] as const, (n) => ({ 1: 50, 2: 30, 3: 14, 4: 6 })[n]);
      const lines: PlannedLine[] = [];
      for (let l = 0; l < lineCount; l += 1) {
        const product = weighted(pool, (p) => (p.def.status === 'ARCHIVED' ? 0.6 : p.def.popularity ?? 1));
        const variant = product.variants.length ? pick(product.variants) : null;
        if (lines.some((line) => line.product.id === product.id && line.variant?.id === variant?.id)) continue;
        const quantity = product.def.category === 'socks' || product.def.price < 30 ? int(1, 3) : chance(0.9) ? 1 : 2;
        const unitPrice = variant && (variant.name.includes('XL') || variant.name.includes('Long')) ? money(product.unitPrice + 5) : product.unitPrice;
        lines.push({ product, variant, quantity, unitPrice, lineTotal: money(unitPrice * quantity) });
      }
      const subtotal = money(lines.reduce((sum, line) => sum + line.lineTotal, 0));

      // Coupon
      const priorOrders = customer ? ordersPerCustomer.get(customer.id) ?? 0 : 0;
      let couponCode: string | null = null;
      if (ageDays >= 15 && ageDays <= 19 && chance(0.45)) couponCode = 'BLACKFRIDAY30';
      else if (ageDays < 10 && subtotal >= 50 && chance(0.3)) couponCode = 'HOLIDAY15';
      else if (customer && priorOrders === 0 && chance(0.35)) couponCode = 'WELCOME10';
      else if (subtotal >= 250 && customer && customer.loyalty > 3 && chance(0.25)) couponCode = 'VIP50';
      else if (subtotal >= 150 && chance(0.08)) couponCode = 'SAVE20';
      else if (chance(0.04)) couponCode = 'FREESHIP';
      const coupon = couponCode ? COUPONS.find((c) => c.code === couponCode)! : null;
      let discountTotal = 0;
      if (coupon?.type === 'PERCENTAGE') discountTotal = money((subtotal * coupon.value) / 100);
      if (coupon?.type === 'FIXED_AMOUNT') discountTotal = money(Math.min(coupon.value, subtotal));
      if (couponCode) couponUsage.set(couponCode, (couponUsage.get(couponCode) ?? 0) + 1);

      // Shipping & payment
      let shippingCode = weighted(['STANDARD', 'EXPRESS', 'NEXT_DAY', 'PICKUP'] as const, (s) => ({ STANDARD: 65, EXPRESS: 18, NEXT_DAY: 7, PICKUP: 10 })[s]);
      if (shippingCode === 'NEXT_DAY' && !['Budapest', 'Wien'].includes(city.city)) shippingCode = 'EXPRESS';
      if (shippingCode === 'PICKUP' && city.city !== 'Budapest') shippingCode = 'STANDARD';
      const method = SHIPPING_METHODS.find((m) => m.code === shippingCode)!;
      const freeShipping = coupon?.type === 'FREE_SHIPPING' || (shippingCode === 'STANDARD' && subtotal >= 100);
      const shippingTotal = freeShipping ? 0 : method.baseRate;
      let paymentCode = weighted(['CARD', 'PAYPAL', 'APPLE_PAY', 'GOOGLE_PAY', 'COD'] as const, (p) => ({ CARD: 50, PAYPAL: 18, APPLE_PAY: 12, GOOGLE_PAY: 10, COD: 10 })[p]);
      if (paymentCode === 'COD' && city.country !== 'HU') paymentCode = 'CARD';

      const discountRatio = subtotal > 0 ? 1 - discountTotal / subtotal : 0;
      const taxTotal = money(lines.reduce((sum, line) => sum + line.lineTotal * 0.2, 0) * discountRatio);
      const grandTotal = money(subtotal - discountTotal + taxTotal + shippingTotal);

      // Lifecycle
      const status = statusForAge(ageHours);
      const actor = () => pick(workers).id;
      const timeline: Prisma.OrderTimelineEventCreateWithoutOrderInput[] = [
        {
          status: 'PENDING',
          note: customer ? 'Order placed from the mobile app.' : 'Guest checkout on the web store.',
          metadata: { source: customer ? 'store' : 'web', stockReserved: true },
          createdAt: new Date(placedAt),
        },
      ];
      let cursor = placedAt;
      const step = (minH: number, maxH: number) => {
        cursor = Math.min(cursor + int(minH * 60, maxH * 60) * 60 * 1000, NOW - 60 * 1000);
        return cursor;
      };
      let paymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED' = paymentCode === 'COD' ? 'PENDING' : chance(0.9) ? 'PAID' : 'PENDING';
      let fulfillmentStatus: 'UNFULFILLED' | 'PARTIAL' | 'FULFILLED' = 'UNFULFILLED';
      let deliveredAt: number | null = null;
      const trackingNumber = `GLS${int(10000000, 99999999)}`;

      if (status === 'CANCELLED') {
        const failed = paymentStatus !== 'PAID' && chance(0.6);
        paymentStatus = failed ? 'FAILED' : paymentStatus === 'PAID' ? 'REFUNDED' : 'PENDING';
        const at = step(1, 30);
        timeline.push({
          status: 'CANCELLED',
          note: failed ? 'Payment failed, order cancelled automatically.' : pick(['Cancelled at customer request.', 'Customer ordered the wrong size.', 'Address could not be verified.']),
          actorId: failed ? null : actor(),
          createdAt: new Date(at),
        });
        for (const line of lines) {
          if (line.product.def.trackInventory === false) continue;
          pushStock(line.variant?.id ?? line.product.id, { at, delta: line.quantity, type: 'RETURN', reason: `Order ORD-${sequence} cancelled`, note: `Order ORD-${sequence}` });
        }
      } else if (status !== 'PENDING') {
        if (paymentCode !== 'COD') paymentStatus = 'PAID';
        timeline.push({ status: 'PROCESSING', note: 'Payment confirmed, picking started.', actorId: actor(), createdAt: new Date(step(0.5, 10)) });
        if (status === 'PROCESSING') {
          fulfillmentStatus = lines.length > 1 && chance(0.25) ? 'PARTIAL' : 'UNFULFILLED';
        } else {
          fulfillmentStatus = 'FULFILLED';
          timeline.push({
            status: 'SHIPPED',
            note: shippingCode === 'PICKUP' ? 'Ready for pickup at the Budapest counter.' : `Handed to GLS. Tracking ${trackingNumber}.`,
            actorId: actor(),
            metadata: shippingCode === 'PICKUP' ? {} : { carrier: 'GLS', trackingNumber },
            createdAt: new Date(step(6, 36)),
          });
          if (status === 'DELIVERED' || status === 'REFUNDED') {
            deliveredAt = step(shippingCode === 'EXPRESS' || shippingCode === 'NEXT_DAY' ? 12 : 30, shippingCode === 'STANDARD' ? 110 : 40);
            if (paymentCode === 'COD') paymentStatus = 'PAID';
            timeline.push({ status: 'DELIVERED', note: shippingCode === 'PICKUP' ? 'Collected by customer.' : 'Delivered by courier.', createdAt: new Date(deliveredAt) });
          }
          if (status === 'REFUNDED') {
            paymentStatus = 'REFUNDED';
            const at = step(48, 240);
            timeline.push({
              status: 'REFUNDED',
              note: pick(['Item returned: did not fit.', 'Item returned: defective zip.', 'Item returned: changed mind.']),
              actorId: pick(managers).id,
              metadata: { amount: grandTotal },
              createdAt: new Date(at),
            });
            for (const line of lines) {
              if (line.product.def.trackInventory === false) continue;
              pushStock(line.variant?.id ?? line.product.id, { at, delta: line.quantity, type: 'RETURN', reason: 'Customer return', note: `Order ORD-${sequence}`, actorId: actor() });
            }
          }
        }
      }

      for (const line of lines) {
        if (line.product.def.trackInventory === false) continue;
        pushStock(line.variant?.id ?? line.product.id, { at: placedAt, delta: -line.quantity, type: 'SALE', reason: 'Store checkout', note: `Order ORD-${sequence}` });
      }

      const number = `ORD-${sequence}`;
      const order = await prisma.order.create({
        data: {
          number,
          customerId: customer?.id ?? null,
          status,
          paymentStatus,
          fulfillmentStatus,
          subtotal,
          discountTotal,
          taxTotal,
          shippingTotal,
          grandTotal,
          couponCode,
          shippingAddress: address,
          billingAddress: address,
          customerNote: chance(0.12) ? pick(ORDER_NOTES) : null,
          internalNotes: chance(0.06) ? pick(INTERNAL_NOTES) : null,
          shippingMethodId: shipping[shippingCode].id,
          paymentMethodId: payments[paymentCode].id,
          createdAt: new Date(placedAt),
          updatedAt: new Date(cursor),
          items: {
            create: lines.map((line) => ({
              productId: line.product.id,
              variantId: line.variant?.id ?? null,
              name: line.variant ? `${line.product.def.name} (${line.variant.name})` : line.product.def.name,
              sku: line.variant?.sku ?? line.product.def.sku,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              taxRate: 20,
              totalPrice: line.lineTotal,
            })),
          },
          timeline: { create: timeline },
        },
      });
      sequence += 1;
      created += 1;
      if (customer) ordersPerCustomer.set(customer.id, priorOrders + 1);
      if (deliveredAt && status === 'DELIVERED') {
        for (const line of lines) deliveredLines.push({ customer, guestName, product: line.product, deliveredAt });
      }

      // Customer push/in-app notifications mirror OrdersService.notifyCustomer.
      if (customer) {
        for (const event of timeline.slice(1)) {
          const titles: Record<string, [string, string]> = {
            PROCESSING: ['Order confirmed', `Your order ${number} is being prepared.`],
            SHIPPED: ['Order shipped', `Your order ${number} is on its way.`],
            DELIVERED: ['Order delivered', `Your order ${number} has been delivered.`],
            CANCELLED: ['Order cancelled', `Your order ${number} has been cancelled.`],
            REFUNDED: ['Order refunded', `A refund for order ${number} has been issued.`],
          };
          const message = titles[event.status];
          if (!message) continue;
          const at = event.createdAt as Date;
          const old = NOW - at.getTime() > 3 * DAY;
          notifications.push({ title: message[0], body: message[1], module: 'orders', targetId: order.id, customerId: customer.id, status: old ? 'READ' : 'UNREAD', readAt: old ? new Date(at.getTime() + HOUR) : null, createdAt: at, updatedAt: at });
        }
      }

      // Staff-facing signals.
      if (grandTotal >= 500) {
        notifications.push({ title: 'High value order', body: `${number} for $${grandTotal.toFixed(2)} needs a fraud check.`, module: 'orders', targetId: order.id, status: ageDays > 2 ? 'READ' : 'UNREAD', readAt: ageDays > 2 ? new Date(placedAt + 2 * HOUR) : null, createdAt: new Date(placedAt), updatedAt: new Date(placedAt) });
      }
      if (paymentStatus === 'FAILED') {
        notifications.push({ title: 'Payment failed', body: `Payment for ${number} was declined.`, module: 'orders', targetId: order.id, status: ageDays > 2 ? 'READ' : 'UNREAD', createdAt: new Date(placedAt), updatedAt: new Date(placedAt) });
      }
      for (const event of timeline) {
        if (!event.actorId) continue;
        audit.push({ actorId: event.actorId, action: 'update', module: 'orders', targetId: order.id, targetLabel: number, metadata: { field: 'status', to: event.status.toLowerCase() }, ip: `10.0.${int(0, 3)}.${int(2, 250)}`, createdAt: event.createdAt as Date });
      }
    }
  }

  for (const [code, usage] of couponUsage) {
    await prisma.coupon.update({ where: { code }, data: { usageCount: usage } });
  }

  // ------------------------------------------------------------- stock ledger
  const finalStock = new Map<string, number>();
  const movements: Prisma.StockMovementCreateManyInput[] = [];
  const keys = products.filter((p) => p.def.trackInventory !== false).flatMap((p) =>
    p.variants.length ? p.variants.map((v) => ({ product: p, variant: v as SeededVariant | null })) : [{ product: p, variant: null }],
  );

  for (const { product, variant } of keys) {
    const key = variant?.id ?? product.id;
    const sellableNow = product.def.status === undefined || product.def.status === 'ACTIVE';
    const scale = Math.max(product.def.popularity ?? 1, 0.4) / Math.max(1, product.variants.length / 3);
    const batch = () => Math.max(6, Math.round(int(15, 40) * scale));
    const events = (stockEvents.get(key) ?? []).sort((a, b) => a.at - b.at);
    const item = await prisma.inventoryItem.create({
      data: { productId: variant ? null : product.id, variantId: variant?.id ?? null, warehouseId: main.id, quantity: 0 },
    });

    let quantity = 0;
    let lastAt = 0;
    const record = (event: StockEvent) => {
      // Keep each item's ledger strictly chronological so quantityBefore/After chain up.
      const at = Math.max(Math.min(event.at, NOW - 10 * 60 * 1000), lastAt + 1000);
      lastAt = at;
      const before = quantity;
      quantity += event.delta;
      movements.push({
        inventoryItemId: item.id,
        productId: product.id,
        variantId: variant?.id ?? null,
        warehouseId: main.id,
        type: event.type,
        quantity: event.delta,
        quantityBefore: before,
        quantityAfter: quantity,
        reason: event.reason,
        note: event.note,
        actorId: event.actorId ?? null,
        createdAt: new Date(at),
      });
    };

    if (product.def.status === 'DRAFT') {
      await prisma.inventoryItem.update({ where: { id: item.id }, data: { incoming: product.def.sku === 'LL-BANK-084' ? 200 : 24 } });
      finalStock.set(key, 0);
      continue;
    }

    record({ at: NOW - (HISTORY_DAYS + 10) * DAY, delta: batch() + 10, type: 'RESTOCK', reason: 'Opening stock', note: 'Initial import from ERP', actorId: managers[0].id });
    let po = 4100 + movements.length;
    for (const event of events) {
      // Re-order before a sale would take the shelf below zero.
      if (event.delta < 0 && quantity + event.delta < 0) {
        record({ at: event.at - int(5, 120) * 60 * 1000, delta: Math.max(batch(), -event.delta), type: 'RESTOCK', reason: `Purchase order PO-${po++} received`, actorId: pick(workers).id });
      }
      record(event);
      if (chance(0.01)) {
        const damaged = Math.min(quantity, int(1, 2));
        if (damaged > 0) record({ at: event.at + int(10, 90) * 60 * 1000, delta: -damaged, type: 'ADJUSTMENT', reason: 'Damaged in warehouse', actorId: pick(workers).id });
      }
    }
    // Keep the shelf healthy unless the product is meant to look low/out of stock.
    if (product.def.endStock === undefined && sellableNow && quantity < 8) {
      record({ at: NOW - int(1, 6) * DAY, delta: batch() + 8, type: 'RESTOCK', reason: `Purchase order PO-${po++} received`, actorId: pick(workers).id });
    }
    if (product.def.endStock !== undefined) {
      const index = product.variants.findIndex((v) => v.id === variant?.id);
      const target = variant ? (index >= 0 && index < product.def.endStock ? 1 : 0) : product.def.endStock;
      if (quantity !== target) {
        record({ at: NOW - int(2, 20) * HOUR, delta: target - quantity, type: 'ADJUSTMENT', reason: 'Cycle count correction', note: 'Stocktake found fewer units than system count.', actorId: pick(managers).id });
      }
    }
    if (product.def.status === 'ARCHIVED' && quantity > 0) {
      record({ at: NOW - 40 * DAY, delta: -quantity, type: 'ADJUSTMENT', reason: 'Discontinued: returned to supplier', actorId: managers[0].id });
    }
    await prisma.inventoryItem.update({ where: { id: item.id }, data: { quantity, createdAt: new Date(NOW - (HISTORY_DAYS + 10) * DAY) } });
    finalStock.set(key, quantity);
  }

  // Secondary warehouses hold part of the range.
  for (const code of ['DEB', 'VIE'] as const) {
    const warehouse = warehouses[code];
    for (const { product, variant } of keys) {
      const sellableNow = product.def.status === undefined || product.def.status === 'ACTIVE';
      if (!sellableNow || product.def.endStock !== undefined || !chance(code === 'DEB' ? 0.55 : 0.4)) continue;
      const key = variant?.id ?? product.id;
      const quantity = int(3, 30);
      const incoming = chance(0.2) ? int(10, 50) : 0;
      const reserved = chance(0.15) ? int(1, Math.min(4, quantity)) : 0;
      const item = await prisma.inventoryItem.create({
        data: { productId: variant ? null : product.id, variantId: variant?.id ?? null, warehouseId: warehouse.id, quantity, incoming, reserved },
      });
      const at = NOW - int(20, 120) * DAY;
      movements.push({ inventoryItemId: item.id, productId: product.id, variantId: variant?.id ?? null, warehouseId: warehouse.id, type: 'RESTOCK', quantity, quantityBefore: 0, quantityAfter: quantity, reason: 'Transfer from MAIN', note: `Transfer TR-${int(200, 899)}`, actorId: pick(workers).id, createdAt: new Date(at) });
      finalStock.set(key, (finalStock.get(key) ?? 0) + quantity);
    }
  }
  for (let start = 0; start < movements.length; start += 1000) {
    await prisma.stockMovement.createMany({ data: movements.slice(start, start + 1000) });
  }

  for (const product of products) {
    let stock: number;
    if (product.variants.length) {
      stock = 0;
      for (const variant of product.variants) {
        const value = finalStock.get(variant.id) ?? 0;
        stock += value;
        await prisma.productVariant.update({ where: { id: variant.id }, data: { stock: value } });
      }
    } else {
      stock = product.def.trackInventory === false ? 9999 : finalStock.get(product.id) ?? 0;
    }
    const sellableNow = product.def.status === undefined || product.def.status === 'ACTIVE';
    await prisma.product.update({
      where: { id: product.id },
      data: {
        stock,
        availability: !sellableNow ? product.def.availability ?? 'UNAVAILABLE' : stock <= 0 && product.def.trackInventory !== false ? 'OUT_OF_STOCK' : 'AVAILABLE',
      },
    });
    if (sellableNow && product.def.trackInventory !== false && stock <= (product.def.lowStockThreshold ?? 5)) {
      const at = new Date(NOW - int(2, 30) * HOUR);
      notifications.push({ title: stock <= 0 ? 'Out of stock' : 'Low stock', body: `${product.def.name} has ${stock} units left.`, module: 'inventory', targetId: product.id, status: 'UNREAD', createdAt: at, updatedAt: at });
    }
  }

  // ------------------------------------------------------------------ reviews
  const reviewed = new Set<string>();
  const reviews: Prisma.ReviewCreateManyInput[] = [];
  for (const line of deliveredLines) {
    if (!chance(0.25)) continue;
    const createdAt = line.deliveredAt + int(1, 14) * DAY;
    if (createdAt > NOW) continue;
    const key = `${line.customer?.id ?? line.guestName}:${line.product.id}`;
    if (reviewed.has(key)) continue;
    reviewed.add(key);
    const rating = weighted([5, 4, 3, 2, 1] as const, (r) => ({ 5: 55, 4: 25, 3: 10, 2: 6, 1: 4 })[r]);
    const template = pick(REVIEW_TEMPLATES[rating]);
    const ageDays = (NOW - createdAt) / DAY;
    const status = ageDays < 4 || chance(0.05) ? 'PENDING' : rating <= 2 && chance(0.15) ? 'REJECTED' : 'APPROVED';
    reviews.push({
      productId: line.product.id,
      customerId: line.customer?.id ?? null,
      customerName: line.customer?.name ?? line.guestName ?? 'Guest',
      customerEmail: line.customer?.email ?? null,
      rating,
      title: template.title,
      content: template.content,
      status,
      moderatedById: status === 'PENDING' ? null : pick([...managers, ...workers]).id,
      moderatedAt: status === 'PENDING' ? null : new Date(Math.min(createdAt + int(2, 48) * HOUR, NOW)),
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
    });
  }
  for (const spam of SPAM_REVIEWS) {
    const createdAt = daysAgo(int(1, 20));
    reviews.push({ productId: pick(sellable).id, customerName: 'Anonymous', rating: 5, ...spam, status: chance(0.5) ? 'PENDING' : 'REJECTED', createdAt, updatedAt: createdAt });
  }
  await prisma.review.createMany({ data: reviews });
  const pendingReviews = reviews.filter((r) => r.status === 'PENDING').length;
  if (pendingReviews) {
    const at = new Date(NOW - 3 * HOUR);
    notifications.push({ title: 'Reviews awaiting moderation', body: `${pendingReviews} new product reviews need approval.`, module: 'reviews', status: 'UNREAD', createdAt: at, updatedAt: at });
  }

  // ----------------------------------------------- wishlists, carts, devices
  const shoppers = customers.filter((c) => c.loyalty >= 1);
  const wishlist: Prisma.WishlistItemCreateManyInput[] = [];
  const carts: Prisma.CartItemCreateManyInput[] = [];
  const pushTokens: Prisma.DevicePushTokenCreateManyInput[] = [];
  for (const [index, customer] of shoppers.entries()) {
    if (index === 0 || chance(0.45)) {
      for (let i = 0; i < int(1, 5); i += 1) {
        wishlist.push({ customerId: customer.id, productId: pick(sellable).id, createdAt: daysAgo(int(0, 60)) });
      }
    }
    if (index === 0 || chance(0.2)) {
      const used = new Set<string>();
      for (let i = 0; i < int(1, 3); i += 1) {
        const product = pick(sellable);
        const variant = product.variants.length ? pick(product.variants) : null;
        if (used.has(product.id)) continue;
        used.add(product.id);
        carts.push({ customerId: customer.id, productId: product.id, variantId: variant?.id ?? null, quantity: int(1, 2), createdAt: daysAgo(int(0, 10)) });
      }
    }
    if (index === 0 || chance(0.4)) {
      pushTokens.push({ customerId: customer.id, token: `ExponentPushToken[demo-${customer.id.slice(0, 18)}]`, platform: chance(0.55) ? 'ios' : 'android' });
    }
  }
  await prisma.wishlistItem.createMany({ data: wishlist, skipDuplicates: true });
  await prisma.cartItem.createMany({ data: carts });
  await prisma.devicePushToken.createMany({ data: pushTokens, skipDuplicates: true });
  for (const customer of customers) {
    const last = await prisma.order.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    if (last) await prisma.customer.update({ where: { id: customer.id }, data: { lastLoginAt: new Date(Math.min(last.createdAt.getTime() + int(0, 20) * DAY, NOW)) } });
  }

  // ------------------------------------------------- staff activity & audit
  const activity: Prisma.UserActivityCreateManyInput[] = [];
  for (const user of users) {
    const days = user.status === 'ACTIVE' ? 60 : 20;
    const offset = user.status === 'ACTIVE' ? 0 : 60;
    for (let d = offset + days; d >= offset; d -= 1) {
      const date = new Date(NOW - d * DAY);
      if ([0, 6].includes(date.getUTCDay()) && !chance(0.15)) continue;
      if (!chance(0.8)) continue;
      const at = new Date(Math.min(date.setUTCHours(7, int(0, 90), 0, 0), NOW - HOUR));
      const ip = `10.0.${int(0, 3)}.${int(2, 250)}`;
      activity.push({ userId: user.id, action: 'auth.login', metadata: { ip, userAgent: pick(['Chrome 131 / Windows', 'Safari 18 / macOS', 'Firefox 133 / Ubuntu']) }, createdAt: at });
      audit.push({ actorId: user.id, action: 'auth.login', module: 'auth', targetId: user.id, targetLabel: user.email, metadata: {}, ip, createdAt: at });
    }
  }
  await prisma.userActivity.createMany({ data: activity });

  const catalogEdits = [
    () => {
      const p = pick(sellable);
      return { module: 'products', action: 'update', targetId: p.id, targetLabel: p.def.name, metadata: { fields: ['basePrice', 'discountPrice'], basePrice: p.def.price } };
    },
    () => {
      const p = pick(sellable);
      return { module: 'products', action: 'update', targetId: p.id, targetLabel: p.def.name, metadata: { fields: ['description', 'images'] } };
    },
    () => {
      const p = pick(sellable);
      return { module: 'inventory', action: 'update', targetId: p.id, targetLabel: p.def.sku, metadata: { type: 'adjustment', reason: 'Cycle count' } };
    },
    () => ({ module: 'coupons', action: 'update', targetLabel: pick(COUPONS).code, metadata: { fields: ['endsAt'] } }),
    () => ({ module: 'reviews', action: 'approve', targetLabel: 'Product review', metadata: { status: 'approved' } }),
    () => ({ module: pick(['orders', 'products', 'customers', 'inventory']), action: 'export', metadata: { format: 'csv' } }),
    () => ({ module: 'settings', action: 'update', targetLabel: 'Store settings', metadata: { fields: ['orderApprovalThreshold'] } }),
    () => ({ module: 'customers', action: 'update', targetLabel: pick(customers).name, metadata: { fields: ['status'] } }),
  ];
  for (let i = 0; i < 160; i += 1) {
    const at = new Date(NOW - int(10, 60 * 24 * 60) * 60 * 1000);
    audit.push({ actorId: pick(activeStaff.filter((u) => u.email !== 'intern@example.test')).id, ...pick(catalogEdits)(), ip: `10.0.${int(0, 3)}.${int(2, 250)}`, createdAt: at });
  }
  audit.push(
    { actorId: managers[0].id, action: 'create', module: 'coupons', targetLabel: 'HOLIDAY15', metadata: { type: 'PERCENTAGE', value: 15 }, createdAt: daysAgo(12) },
    { actorId: managers[0].id, action: 'create', module: 'coupons', targetLabel: 'BLACKFRIDAY30', metadata: { type: 'PERCENTAGE', value: 30 }, createdAt: daysAgo(25) },
    { actorId: users[0].id, action: 'manage', module: 'users', targetLabel: 'peter.szabo@example.test', metadata: { status: 'SUSPENDED', reason: 'Repeated policy violations' }, createdAt: daysAgo(35) },
    { actorId: users[0].id, action: 'manage', module: 'users', targetLabel: 'julia.meyer@example.test', metadata: { status: 'DEACTIVATED', reason: 'Left the company' }, createdAt: daysAgo(62) },
    { actorId: users[0].id, action: 'update', module: 'shipping', targetLabel: 'INTL', metadata: { active: false }, createdAt: daysAgo(18) },
  );
  for (let start = 0; start < audit.length; start += 1000) {
    await prisma.auditLog.createMany({ data: audit.slice(start, start + 1000) });
  }

  // A few broadcast notices for the admin bell.
  const notices: Array<[string, string, string, number]> = [
    ['Black Friday recap', 'Black Friday weekend closed. See the dashboard for sales by day.', 'dashboard', 14],
    ['Vienna Hub inbound', 'Container with 1,200 units arriving at VIE on Thursday.', 'inventory', 2],
    ['Carrier delay', 'GLS reports 1 day delays for deliveries to Germany this week.', 'orders', 1],
    ['New team member', 'Sofia Berg joined the warehouse team.', 'users', 40],
  ];
  for (const [title, body, module, age] of notices) {
    const at = daysAgo(age);
    notifications.push({ title, body, module, status: age > 3 ? 'READ' : 'UNREAD', readAt: age > 3 ? at : null, createdAt: at, updatedAt: at });
  }
  await prisma.notification.createMany({ data: notifications });

  return { orders: created, movements: movements.length, reviews: reviews.length, notifications: notifications.length, audit: audit.length };
}

// ------------------------------------------------------------------- main

async function main() {
  const passwordHash = await argon2.hash('password123');
  const roleByName = await seedRoles();
  const users = await seedStaff(roleByName, passwordHash);
  const warehouses = await seedWarehouses();
  const categories = await seedCategories();
  const brands = await seedBrands();
  const products = await seedProducts(categories, brands);
  const customers = await seedCustomers(passwordHash);
  const { shipping, payments } = await seedCommerceConfig();
  await seedPromotions(prisma, NOW);

  await prisma.appSettings.upsert({
    where: { singleton: true },
    update: { ...COMPANY, storeLogoUrl: image('northwind-logo', 256, 256), defaultWarehouseId: warehouses.MAIN.id, orderApprovalThreshold: 500, lowStockDigestEnabled: true },
    create: { singleton: true, ...COMPANY, storeLogoUrl: image('northwind-logo', 256, 256), defaultWarehouseId: warehouses.MAIN.id, orderApprovalThreshold: 500, lowStockDigestEnabled: true },
  });

  if (await prisma.order.findUnique({ where: { number: HISTORY_MARKER } })) {
    console.log('Reference data refreshed. Order history already present, skipping generation.');
    return;
  }
  const stats = await seedHistory({ users, warehouses, products, customers, shipping, payments });
  console.log(
    `Seeded ${COMPANY.storeName}: ${users.length} staff, ${customers.length} customers, ${products.length} products, ` +
      `${stats.orders} orders, ${stats.movements} stock movements, ${stats.reviews} reviews, ` +
      `${stats.notifications} notifications, ${stats.audit} audit entries.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
