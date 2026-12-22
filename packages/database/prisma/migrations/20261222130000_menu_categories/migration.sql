-- Menu categories: caterer-defined categories (built-ins are seeded and can be renamed/deleted).
-- Enum ItemCategory -> TEXT keeps every existing value; no rows are removed or rewritten.

CREATE TABLE IF NOT EXISTS "menu_categories" (
    "id" TEXT NOT NULL,
    "catererId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "isBuiltIn" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "menu_categories_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "menu_categories_catererId_slug_key" ON "menu_categories"("catererId", "slug");
CREATE INDEX IF NOT EXISTS "menu_categories_catererId_sortOrder_idx" ON "menu_categories"("catererId", "sortOrder");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'menu_categories_catererId_fkey') THEN
    ALTER TABLE "menu_categories"
      ADD CONSTRAINT "menu_categories_catererId_fkey"
      FOREIGN KEY ("catererId") REFERENCES "caterers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "menu_items" ALTER COLUMN "category" TYPE TEXT USING "category"::text;
ALTER TABLE "quote_line_items" ALTER COLUMN "category" TYPE TEXT USING "category"::text;

INSERT INTO "menu_categories" ("id", "catererId", "slug", "label", "isBuiltIn", "sortOrder", "updatedAt")
SELECT 'mc_' || c."id" || '_' || b.slug, c."id", b.slug, b.label, true, b.sort, CURRENT_TIMESTAMP
FROM "caterers" c
CROSS JOIN (VALUES
  ('appetizer', 'Appetizers', 1),
  ('veg_gravy', 'Veg Gravy', 2),
  ('chicken_gravy', 'Chicken Gravy', 3),
  ('mutton_gravy', 'Mutton Gravy', 4),
  ('rice_chicken', 'Rice & Chicken', 5),
  ('rice_mutton', 'Rice & Mutton', 6),
  ('breads', 'Breads', 7),
  ('side_items', 'Side Items', 8),
  ('bbq', 'BBQ', 9),
  ('dessert', 'Desserts', 10),
  ('beverages', 'Beverages', 11),
  ('equipment', 'Equipment', 12),
  ('delivery', 'Delivery', 13),
  ('labor', 'Labor & Staffing', 14),
  ('other', 'Other', 15)
) AS b(slug, label, sort)
ON CONFLICT ("catererId", "slug") DO NOTHING;
