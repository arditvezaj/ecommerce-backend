-- Notifications in each reader's language: system notifications keep a
-- message key and its values, and push devices remember their app language.

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN "messageKey" TEXT,
ADD COLUMN "messageParams" JSONB;

-- AlterTable
ALTER TABLE "DevicePushToken" ADD COLUMN "locale" TEXT;

-- AlterTable
ALTER TABLE "StaffDevicePushToken" ADD COLUMN "locale" TEXT;
