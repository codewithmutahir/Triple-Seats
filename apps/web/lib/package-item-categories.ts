import type { ItemCategory, MenuItem } from "@/components/quote/types";
import { PACKAGE_ITEM_SECTIONS } from "@/lib/event-customer-types";
import type { MenuCategory } from "@/lib/menu-categories";

type MenuItemsByCategory = Partial<Record<ItemCategory, MenuItem[]>>;

function normalizeLabel(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function startsWithLabel(label: string, prefix: string): boolean {
  return label === prefix || label.startsWith(`${prefix} `);
}

export function categoriesForPackageItem(
  label: string,
  menuCategories: MenuCategory[],
  menuItemsByCategory: MenuItemsByCategory
): ItemCategory[] {
  const exactMatch = PACKAGE_ITEM_SECTIONS[label];
  if (exactMatch) return [exactMatch];

  const normalizedLabel = normalizeLabel(label);
  if (!normalizedLabel) return [];

  const categoryMatches = menuCategories
    .filter((category) => {
      const normalizedCategory = normalizeLabel(category.label);
      return (
        normalizedCategory === normalizedLabel ||
        startsWithLabel(normalizedLabel, normalizedCategory) ||
        startsWithLabel(normalizedCategory, normalizedLabel)
      );
    })
    .map((category) => category.slug);
  if (categoryMatches.length > 0) return [...new Set(categoryMatches)];

  const legacyMatches = Object.entries(PACKAGE_ITEM_SECTIONS)
    .filter(([alias]) => startsWithLabel(normalizedLabel, normalizeLabel(alias)))
    .map(([, category]) => category);
  if (legacyMatches.length > 0) return [...new Set(legacyMatches)];

  const itemMatch = Object.entries(menuItemsByCategory).find(([, items]) =>
    items?.some((item) => normalizeLabel(item.name) === normalizedLabel)
  );
  return itemMatch ? [itemMatch[0]] : [];
}

export function menuItemsForPackageItem(
  label: string,
  menuCategories: MenuCategory[],
  menuItemsByCategory: MenuItemsByCategory
): MenuItem[] {
  const categories = categoriesForPackageItem(label, menuCategories, menuItemsByCategory);
  const seen = new Set<string>();

  return categories.flatMap((category) =>
    (menuItemsByCategory[category] ?? []).filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
  );
}
