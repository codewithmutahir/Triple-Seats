-- Additive, nullable: tray consumption base qty per guest band (no data change).
ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "consumptionBands" JSONB;
