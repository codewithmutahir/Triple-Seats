import { prisma } from "@tripeseats/database";

type DbLike = Pick<typeof prisma, "menuCategory">;

/** Built-in categories seeded for every caterer (slugs match the old ItemCategory enum). */
export const BUILT_IN_CATEGORIES = [
  { slug: "appetizer", label: "Appetizers", sortOrder: 1 },
  { slug: "veg_gravy", label: "Veg Gravy", sortOrder: 2 },
  { slug: "chicken_gravy", label: "Chicken Gravy", sortOrder: 3 },
  { slug: "mutton_gravy", label: "Mutton Gravy", sortOrder: 4 },
  { slug: "rice_chicken", label: "Rice & Chicken", sortOrder: 5 },
  { slug: "rice_mutton", label: "Rice & Mutton", sortOrder: 6 },
  { slug: "breads", label: "Breads", sortOrder: 7 },
  { slug: "side_items", label: "Side Items", sortOrder: 8 },
  { slug: "bbq", label: "BBQ", sortOrder: 9 },
  { slug: "dessert", label: "Desserts", sortOrder: 10 },
  { slug: "beverages", label: "Beverages", sortOrder: 11 },
  { slug: "equipment", label: "Equipment", sortOrder: 12 },
  { slug: "delivery", label: "Delivery", sortOrder: 13 },
  { slug: "labor", label: "Labor & Staffing", sortOrder: 14 },
  { slug: "other", label: "Other", sortOrder: 15 }
] as const;

export const CATEGORY_LABEL_MAX = 60;
const SLUG_MAX = 40;
/** Slug shape stored in the DB: lowercase letters, digits, underscores. */
export const CATEGORY_SLUG_RE = /^[a-z0-9][a-z0-9_]{0,39}$/;

/**
 * Turn a typed label into a stable slug ("Chicken Tikka 2" → "chicken_tikka_2").
 * Returns null when nothing usable is left (e.g. only symbols).
 */
export function slugifyCategoryLabel(label: string): string | null {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/_+$/g, "");
  return CATEGORY_SLUG_RE.test(slug) ? slug : null;
}

/** Accept only well-formed slugs. Existence for a caterer is checked separately. */
export function isValidCategorySlug(value: unknown): value is string {
  return typeof value === "string" && CATEGORY_SLUG_RE.test(value);
}

/** Idempotently seed the built-in categories for a caterer (new caterers, or rows missing). */
export async function ensureBuiltInCategories(catererId: string, db: DbLike = prisma) {
  await db.menuCategory.createMany({
    data: BUILT_IN_CATEGORIES.map((c) => ({
      catererId,
      slug: c.slug,
      label: c.label,
      isBuiltIn: true,
      sortOrder: c.sortOrder
    })),
    skipDuplicates: true
  });
}

/** Does this caterer have a category with this slug? */
export async function categoryExistsForCaterer(
  catererId: string,
  slug: string,
  db: DbLike = prisma
): Promise<boolean> {
  const find = () =>
    db.menuCategory.findFirst({ where: { catererId, slug }, select: { id: true } });
  if (await find()) return true;
  // Built-ins may not be seeded yet for a brand-new caterer: seed once and retry.
  if (BUILT_IN_CATEGORIES.some((c) => c.slug === slug)) {
    await ensureBuiltInCategories(catererId, db);
    return Boolean(await find());
  }
  return false;
}
