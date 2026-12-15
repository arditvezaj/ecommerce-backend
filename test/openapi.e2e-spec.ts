import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { createSwaggerDocument } from '../src/swagger';

describe('OpenAPI contract (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.SKIP_PRISMA_CONNECT = 'true';
    process.env.DATABASE_URL ??=
      'postgresql://ecommerce:ecommerce@localhost:5432/ecommerce_admin?schema=public';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.SKIP_PRISMA_CONNECT;
  });

  it('documents every requested REST endpoint and bearer authentication', () => {
    const document = createSwaggerDocument(app);
    const paths = Object.keys(document.paths);

    expect(document.components?.securitySchemes).toHaveProperty('bearer');
    expect(paths).toEqual(
      expect.arrayContaining([
        '/auth/login',
        '/auth/refresh',
        '/auth/logout',
        '/auth/me',
        '/dashboard/metrics',
        '/products',
        '/products/all',
        '/products/{id}',
        '/products/bulk-delete',
        '/products/bulk-status',
        '/products/export',
        '/categories',
        '/categories/{id}',
        '/brands',
        '/brands/{id}',
        '/inventory',
        '/inventory/warehouses',
        '/inventory/movements',
        '/inventory/adjustments',
        '/inventory/export',
        '/orders',
        '/orders/{id}',
        '/orders/{id}/status',
        '/orders/{id}/cancel',
        '/orders/{id}/refund',
        '/orders/export',
        '/users',
        '/users/{id}',
        '/users/{id}/status',
        '/users/{id}/permission-overrides',
        '/profile',
        '/roles',
        '/roles/{id}',
        '/deals',
        '/deals/{id}',
        '/deals/bulk-delete',
        '/deals/bulk-active',
        '/deals/export',
        '/reviews',
        '/reviews/{id}',
        '/reviews/{id}/status',
        '/reviews/bulk-status',
        '/reviews/bulk-delete',
        '/reviews/export',
        '/notifications',
        '/notifications/{id}',
        '/notifications/{id}/read',
        '/notifications/bulk-read',
        '/notifications/mark-all-read',
        '/notifications/bulk-delete',
        '/notifications/export',
        '/audit-logs',
        '/audit-logs/export',
        '/settings/overview',
        '/settings',
        '/taxes',
        '/taxes/{id}',
        '/shipping-methods',
        '/shipping-methods/{id}',
        '/payment-methods',
        '/payment-methods/{id}',
        '/media/images',
        '/media',
        '/media/{id}',
        '/profile',
        '/inventory/{id}',
        '/inventory/warehouses/{id}',
        '/customers',
        '/customers/{id}',
        '/customers/{id}/status',
        '/customers/export',
        '/store/config',
        '/store/categories',
        '/store/categories/{idOrSlug}',
        '/store/brands',
        '/store/brands/{idOrSlug}',
        '/store/products',
        '/store/products/{idOrSlug}',
        '/store/products/{id}/reviews',
        '/store/auth/register',
        '/store/auth/login',
        '/store/auth/refresh',
        '/store/auth/logout',
        '/store/auth/me',
        '/store/auth/me/avatar',
        '/store/auth/change-password',
        '/store/cart',
        '/store/cart/items',
        '/store/cart/items/{id}',
        '/store/cart/merge',
        '/store/coupons/validate',
        '/store/checkout',
        '/store/orders',
        '/store/orders/{id}',
        '/store/orders/{id}/cancel',
        '/store/orders/{id}/invoice',
        '/store/orders/{id}/invoice/link',
        '/store/invoices/download',
        '/store/addresses',
        '/store/addresses/{id}',
        '/store/addresses/{id}/default',
        '/store/wishlist',
        '/store/wishlist/{productId}',
        '/store/reviews/mine',
        '/store/notifications',
        '/store/notifications/unread-count',
        '/store/notifications/{id}/read',
        '/store/notifications/read-all',
        '/store/notifications/{id}',
        '/store/devices',
        '/store/devices/{token}',
      ]),
    );

    expect(document.paths['/products']?.get?.security).toEqual([
      { bearer: [] },
    ]);
    expect(document.paths['/auth/login']?.post?.security).toBeUndefined();
    expect(document.paths['/store/products']?.get?.security).toBeUndefined();
    expect(document.paths['/store/cart']?.get?.security).toEqual([
      { bearer: [] },
    ]);
  });
});
