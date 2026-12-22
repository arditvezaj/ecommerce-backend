-- Staff mode in the mobile app: staff push tokens, refund requests, and
-- read-only order/product/inventory access for the Intern role.

-- CreateTable
CREATE TABLE "StaffDevicePushToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffDevicePushToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffDevicePushToken_token_key" ON "StaffDevicePushToken"("token");

-- CreateIndex
CREATE INDEX "StaffDevicePushToken_userId_idx" ON "StaffDevicePushToken"("userId");

-- AddForeignKey
ALTER TABLE "StaffDevicePushToken" ADD CONSTRAINT "StaffDevicePushToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "refundRequestedAt" TIMESTAMP(3),
ADD COLUMN "refundRequestReason" TEXT,
ADD COLUMN "refundRequestedById" UUID;

-- CreateIndex
CREATE INDEX "Order_refundRequestedAt_idx" ON "Order"("refundRequestedAt");

-- Interns get read-only orders, products and inventory (staff app lookups).
-- Merged into the existing JSON so other grants on the role are kept.
UPDATE "Role"
SET "permissions" = "permissions"
  || jsonb_build_object('orders', COALESCE("permissions"->'orders', '{}'::jsonb) || '{"view": true}'::jsonb)
  || jsonb_build_object('products', COALESCE("permissions"->'products', '{}'::jsonb) || '{"view": true}'::jsonb)
  || jsonb_build_object('inventory', COALESCE("permissions"->'inventory', '{}'::jsonb) || '{"view": true}'::jsonb)
WHERE "name" = 'Intern' AND "system" = true;
