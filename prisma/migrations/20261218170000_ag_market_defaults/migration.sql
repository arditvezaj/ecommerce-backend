-- AG Market defaults: euro prices and Albanian invoices/emails.
ALTER TABLE "AppSettings" ALTER COLUMN "storeName" SET DEFAULT 'AG Market';
ALTER TABLE "AppSettings" ALTER COLUMN "currency" SET DEFAULT 'EUR';
ALTER TABLE "AppSettings" ALTER COLUMN "defaultLocale" SET DEFAULT 'sq';
