import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import {
  AccountController,
  StoreGiftCardsController,
} from './account/account.controller';
import { AccountService } from './account/account.service';
import { CustomerRemindersService } from './account/customer-reminders.service';
import { SocialIdentityService } from './auth/social-identity.service';
import { AddressesController } from './addresses/addresses.controller';
import { AddressesService } from './addresses/addresses.service';
import { CustomerAuthCodesService } from './auth/customer-auth-codes.service';
import { CustomerAuthController } from './auth/customer-auth.controller';
import { CustomerAuthService } from './auth/customer-auth.service';
import { CustomerJwtStrategy } from './auth/customer-jwt.strategy';
import { CartController } from './cart/cart.controller';
import { CartService } from './cart/cart.service';
import { GuestCartController } from './cart/guest-cart.controller';
import { PricingService } from './cart/pricing.service';
import { CatalogController } from './catalog/catalog.controller';
import { CatalogService } from './catalog/catalog.service';
import { CheckoutController } from './checkout/checkout.controller';
import { CheckoutService } from './checkout/checkout.service';
import { StoreSettingsService } from './common/store-settings.service';
import { DevicesController } from './devices/devices.controller';
import { DevicesService } from './devices/devices.service';
import { InvoicesService } from './invoices/invoices.service';
import { LogoLoader } from './invoices/logo-loader';
import { OrderEmailService } from './invoices/order-email.service';
import {
  StoreInvoiceLinksController,
  StoreInvoicesController,
} from './invoices/store-invoices.controller';
import { StoreNotificationsController } from './notifications/store-notifications.controller';
import { StoreNotificationsService } from './notifications/store-notifications.service';
import { GuestOrdersController } from './orders/guest-orders.controller';
import {
  GuestReturnsController,
  StoreReturnsController,
} from './orders/store-returns.controller';
import { StoreUploadsController } from './common/store-uploads.controller';
import { OrderDocumentsService } from '../orders/order-documents.service';
import { ReturnsService } from '../orders/returns.service';
import { StoreOrdersController } from './orders/store-orders.controller';
import { StoreOrdersService } from './orders/store-orders.service';
import { StoreReviewsController } from './reviews/store-reviews.controller';
import { StoreReviewsService } from './reviews/store-reviews.service';
import { WishlistController } from './wishlist/wishlist.controller';
import { WishlistService } from './wishlist/wishlist.service';

/**
 * Customer-facing API for the mobile shopping app, mounted under /store.
 * Customers authenticate separately from admin users (customer-jwt).
 */
@Module({
  imports: [PassportModule, JwtModule.register({}), AuditLogsModule],
  controllers: [
    CustomerAuthController,
    CatalogController,
    CartController,
    GuestCartController,
    CheckoutController,
    StoreOrdersController,
    GuestOrdersController,
    StoreReturnsController,
    GuestReturnsController,
    StoreUploadsController,
    AccountController,
    StoreGiftCardsController,
    StoreInvoicesController,
    StoreInvoiceLinksController,
    AddressesController,
    WishlistController,
    StoreReviewsController,
    StoreNotificationsController,
    DevicesController,
  ],
  providers: [
    CustomerJwtStrategy,
    CustomerAuthCodesService,
    CustomerAuthService,
    StoreSettingsService,
    CatalogService,
    PricingService,
    CartService,
    CheckoutService,
    StoreOrdersService,
    AddressesService,
    WishlistService,
    StoreReviewsService,
    StoreNotificationsService,
    DevicesService,
    LogoLoader,
    InvoicesService,
    OrderEmailService,
    OrderDocumentsService,
    ReturnsService,
    AccountService,
    CustomerRemindersService,
    SocialIdentityService,
  ],
  /** Shared with the staff order endpoints (OrdersModule). */
  exports: [
    InvoicesService,
    CheckoutService,
    PricingService,
    ReturnsService,
    OrderDocumentsService,
  ],
})
export class StoreModule {}
