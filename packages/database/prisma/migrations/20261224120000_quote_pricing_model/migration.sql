
-- CreateEnum
CREATE TYPE "PricingModel" AS ENUM ('by_tray', 'per_head');

-- AlterTable (nullable: null means "use event-type default")
ALTER TABLE "quotes" ADD COLUMN "pricingModel" "PricingModel";
