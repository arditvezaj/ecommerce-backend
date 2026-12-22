import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditLogsModule } from './audit-logs/audit-logs.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { BrandsModule } from './brands/brands.module';
import { CategoriesModule } from './categories/categories.module';
import { sharedThrottlerStorage } from './common/cache/resilient-throttler-storage';
import { RequestLocaleMiddleware } from './common/i18n/request-locale';
import { JobsModule } from './common/jobs/jobs.module';
import { StorageModule } from './common/storage/storage.module';
import { validateEnv } from './config/env';
import { HealthController } from './health.controller';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { RequestLoggerMiddleware } from './common/middleware/request-logger.middleware';
import { CustomersModule } from './customers/customers.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DealsModule } from './deals/deals.module';
import { InventoryModule } from './inventory/inventory.module';
import { MailModule } from './mail/mail.module';
import { MediaModule } from './media/media.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrdersModule } from './orders/orders.module';
import { PaymentMethodsModule } from './payment-methods/payment-methods.module';
import { PaymentsModule } from './payments/payments.module';
import { PermissionsModule } from './permissions/permissions.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProductsModule } from './products/products.module';
import { PushModule } from './push/push.module';
import { ReviewsModule } from './reviews/reviews.module';
import { RolesModule } from './roles/roles.module';
import { SettingsModule } from './settings/settings.module';
import { ShippingMethodsModule } from './shipping-methods/shipping-methods.module';
import { ShippingZonesModule } from './shipping-zones/shipping-zones.module';
import { StaffModule } from './staff/staff.module';
import { ContentModule } from './content/content.module';
import { GiftCardsModule } from './gift-cards/gift-cards.module';
import { ReportsModule } from './reports/reports.module';
import { SupportModule } from './support/support.module';
import { StoreModule } from './store/store.module';
import { TaxesModule } from './taxes/taxes.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRootAsync({
      useFactory: () => ({
        throttlers: [
          {
            ttl: Number(process.env.RATE_LIMIT_TTL_MS ?? 60_000),
            limit: Number(process.env.RATE_LIMIT_MAX ?? 300),
          },
        ],
        storage: sharedThrottlerStorage(),
      }),
    }),
    PrismaModule,
    JobsModule,
    StorageModule,
    PermissionsModule,
    PushModule,
    MailModule,
    PaymentsModule,
    AuthModule,
    DashboardModule,
    ProductsModule,
    CategoriesModule,
    BrandsModule,
    InventoryModule,
    OrdersModule,
    CustomersModule,
    UsersModule,
    RolesModule,
    DealsModule,
    ReviewsModule,
    NotificationsModule,
    AuditLogsModule,
    SettingsModule,
    TaxesModule,
    ShippingMethodsModule,
    ShippingZonesModule,
    PaymentMethodsModule,
    MediaModule,
    StoreModule,
    StaffModule,
    GiftCardsModule,
    SupportModule,
    ContentModule,
    ReportsModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(
        RequestIdMiddleware,
        RequestLocaleMiddleware,
        RequestLoggerMiddleware,
      )
      .forRoutes('*');
  }
}
