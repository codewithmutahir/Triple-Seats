-- Per-caterer increment chart for tray consumption (percent). NULL = default 100/110/120.
ALTER TABLE "caterers" ADD COLUMN IF NOT EXISTS "consumptionIncrements" JSONB;
