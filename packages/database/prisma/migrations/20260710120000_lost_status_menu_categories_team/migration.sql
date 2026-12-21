-- EventStatus: add lost
ALTER TYPE "EventStatus" ADD VALUE IF NOT EXISTS 'lost';

-- ItemCategory: add new values
-- Kept in its own migration step: Postgres does not allow a newly added enum value
-- to be used in the same transaction, so the backfill lives in the next migration.
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'veg_gravy';
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'chicken_gravy';
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'mutton_gravy';
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'rice_chicken';
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'rice_mutton';
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'breads';
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'side_items';
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'beverages';
