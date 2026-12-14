import * as argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import { ROLE_PERMISSION_MATRIX } from '../src/permissions/permissions.constants';

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await argon2.hash('password123');

  const roles = await Promise.all(
    Object.entries(ROLE_PERMISSION_MATRIX).map(([name, permissions]) =>
      prisma.role.upsert({
        where: { name },
        update: { permissions, system: true },
        create: {
          name,
          system: true,
          description: `${name} system role`,
          permissions,
        },
      }),
    ),
  );

  const roleByName = Object.fromEntries(roles.map((role) => [role.name, role]));

  await Promise.all([
    prisma.user.upsert({
      where: { email: 'admin@example.test' },
      update: { passwordHash, roleId: roleByName.Administrator.id, status: 'ACTIVE' },
      create: {
        email: 'admin@example.test',
        name: 'Admin User',
        passwordHash,
        roleId: roleByName.Administrator.id,
      },
    }),
    prisma.user.upsert({
      where: { email: 'manager@example.test' },
      update: { passwordHash, roleId: roleByName.Manager.id, status: 'ACTIVE' },
      create: {
        email: 'manager@example.test',
        name: 'Manager User',
        passwordHash,
        roleId: roleByName.Manager.id,
      },
    }),
    prisma.user.upsert({
      where: { email: 'worker@example.test' },
      update: { passwordHash, roleId: roleByName.Worker.id, status: 'ACTIVE' },
      create: {
        email: 'worker@example.test',
        name: 'Worker User',
        passwordHash,
        roleId: roleByName.Worker.id,
      },
    }),
  ]);

  const warehouse = await prisma.warehouse.upsert({
    where: { code: 'MAIN' },
    update: {},
    create: {
      name: 'Main Warehouse',
      code: 'MAIN',
      address: { city: 'Budapest', country: 'HU' },
    },
  });

  const category = await prisma.category.upsert({
    where: { slug: 'apparel' },
    update: {},
    create: { name: 'Apparel', slug: 'apparel', active: true, displayOrder: 1 },
  });

  const brand = await prisma.brand.upsert({
    where: { slug: 'northwind' },
    update: {},
    create: { name: 'Northwind', slug: 'northwind', active: true, displayOrder: 1 },
  });

  const product = await prisma.product.upsert({
    where: { sku: 'NW-HOODIE-001' },
    update: {},
    create: {
      name: 'Northwind Hoodie',
      slug: 'northwind-hoodie',
      sku: 'NW-HOODIE-001',
      description: 'Seed product for admin testing.',
      shortDescription: 'Soft cotton hoodie.',
      featured: true,
      taxRate: 20,
      lowStockThreshold: 5,
      status: 'ACTIVE',
      availability: 'AVAILABLE',
      basePrice: 79,
      costPrice: 35,
      discountPrice: 59,
      stock: 25,
      categoryId: category.id,
      brandId: brand.id,
      images: {
        create: [{ url: 'https://example.test/images/hoodie.jpg', alt: 'Hoodie' }],
      },
    },
  });

  const inventoryItem = await prisma.inventoryItem.findFirst({
    where: { productId: product.id, variantId: null, warehouseId: warehouse.id },
  });

  if (inventoryItem) {
    await prisma.inventoryItem.update({
      where: { id: inventoryItem.id },
      data: { quantity: 25 },
    });
  } else {
    await prisma.inventoryItem.create({
      data: {
      productId: product.id,
      warehouseId: warehouse.id,
      quantity: 25,
      },
    });
  }

  // Mobile app test account: customer@example.test / password123
  const customer = await prisma.customer.upsert({
    where: { email: 'customer@example.test' },
    update: { passwordHash, status: 'ACTIVE' },
    create: {
      email: 'customer@example.test',
      name: 'Example Customer',
      passwordHash,
    },
  });

  const existingAddress = await prisma.customerAddress.findFirst({
    where: { customerId: customer.id },
  });
  if (!existingAddress) {
    await prisma.customerAddress.create({
      data: {
        customerId: customer.id,
        label: 'Home',
        name: 'Example Customer',
        line1: 'Andrássy út 1',
        city: 'Budapest',
        postalCode: '1061',
        country: 'HU',
        isDefault: true,
      },
    });
  }

  await prisma.order.upsert({
    where: { number: 'ORD-1001' },
    update: {},
    create: {
      number: 'ORD-1001',
      customerId: customer.id,
      status: 'PROCESSING',
      paymentStatus: 'PAID',
      subtotal: 59,
      taxTotal: 11.8,
      shippingTotal: 5,
      grandTotal: 75.8,
      shippingAddress: {
        name: 'Example Customer',
        line1: 'Andrássy út 1',
        city: 'Budapest',
        postalCode: '1061',
        country: 'HU',
      },
      items: {
        create: [
          {
            productId: product.id,
            name: product.name,
            sku: product.sku,
            quantity: 1,
            unitPrice: 59,
            taxRate: 20,
            totalPrice: 59,
          },
        ],
      },
      timeline: {
        create: [{ status: 'PROCESSING', note: 'Seed order created.' }],
      },
    },
  });

  await prisma.coupon.upsert({
    where: { code: 'WELCOME10' },
    update: {},
    create: {
      code: 'WELCOME10',
      name: 'Welcome 10%',
      description: '10% off your first order.',
      type: 'PERCENTAGE',
      value: 10,
    },
  });

  await prisma.taxRule.upsert({
    where: { code: 'VAT20' },
    update: {},
    create: { code: 'VAT20', name: 'VAT 20%', rate: 20, country: 'HU', region: 'HU' },
  });

  await prisma.shippingMethod.upsert({
    where: { code: 'STANDARD' },
    update: {},
    create: {
      code: 'STANDARD',
      name: 'Standard Shipping',
      baseRate: 5,
      estimatedDays: '3-5',
      rules: { freeShippingThreshold: 100 },
    },
  });

  await prisma.paymentMethod.upsert({
    where: { code: 'CARD' },
    update: {},
    create: { code: 'CARD', name: 'Credit Card', provider: 'stripe' },
  });

  await prisma.review.createMany({
    data: [
      {
        productId: product.id,
        customerId: customer.id,
        customerName: 'Example Customer',
        customerEmail: 'customer@example.test',
        rating: 5,
        title: 'Great hoodie',
        content: 'Soft fabric and fast shipping.',
        status: 'APPROVED',
      },
    ],
    skipDuplicates: true,
  });

  if (!(await prisma.notification.findFirst({ where: { title: 'Welcome' } }))) {
    await prisma.notification.create({
      data: {
        title: 'Welcome',
        body: 'The ecommerce admin API has been seeded.',
        module: 'dashboard',
      },
    });
  }

  await prisma.appSettings.upsert({
    where: { singleton: true },
    update: { defaultWarehouseId: warehouse.id },
    create: {
      singleton: true,
      storeName: 'Ecommerce Admin',
      storeDescription: 'Demo store for the admin dashboard and mobile app.',
      currency: 'USD',
      timezone: 'Europe/Budapest',
      supportEmail: 'support@example.test',
      defaultWarehouseId: warehouse.id,
    },
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
