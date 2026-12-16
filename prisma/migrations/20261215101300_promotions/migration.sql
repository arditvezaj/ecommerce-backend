-- CreateEnum
CREATE TYPE "PromotionLinkType" AS ENUM ('NONE', 'CATEGORY', 'BRAND', 'PRODUCT', 'SEARCH', 'FEATURED');

-- CreateTable
CREATE TABLE "Promotion" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "badge" TEXT,
    "ctaLabel" TEXT,
    "theme" TEXT NOT NULL DEFAULT 'teal',
    "imageUrl" TEXT,
    "couponCode" TEXT,
    "linkType" "PromotionLinkType" NOT NULL DEFAULT 'NONE',
    "linkValue" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Promotion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Promotion_slug_key" ON "Promotion"("slug");
