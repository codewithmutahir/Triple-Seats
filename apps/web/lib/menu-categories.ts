import {
  CATEGORY_LABELS,
  MENU_SECTION_GROUPS,
  MENU_SECTIONS,
  type ItemCategory
} from "@/components/quote/types";

/** A caterer's category, as returned by GET /api/menu-categories (and the quote builder payload). */
export type MenuCategory = {
  id: string;
  slug: string;
  label: string;
  isBuiltIn: boolean;
  sortOrder: number;
};

export type MenuSection = {
  category: ItemCategory;
  label: string;
  borderClass: string;
  emptyMessage: string;
};

export type MenuSectionGroup = {
  groupLabel: string;
  categories: ItemCategory[];
};

const CUSTOM_BORDER_CLASS = "border-l-slate-400";
export const CUSTOM_GROUP_LABEL = "Custom";

/**
 * Sections in the caterer's category order. Built-ins keep their styling and empty text;
 * custom categories get the default styling. Labels always come from the category list,
 * so a renamed built-in shows its new name.
 */
export function buildMenuSections(categories: MenuCategory[]): MenuSection[] {
  return categories.map((c) => {
    const builtIn = MENU_SECTIONS.find((s) => s.category === c.slug);
    if (builtIn) return { ...builtIn, label: c.label };
    return {
      category: c.slug,
      label: c.label,
      borderClass: CUSTOM_BORDER_CLASS,
      emptyMessage: `No ${c.label} items yet — add from suggestions above`
    };
  });
}

/**
 * Built-in groups (Starters, Main Course, ...) filtered to the categories that exist,
 * plus one "Custom" group for every caterer-defined category.
 * "other" is not grouped (matches the existing quote builder).
 */
export function buildMenuSectionGroups(categories: MenuCategory[]): MenuSectionGroup[] {
  const existing = new Set(categories.map((c) => c.slug));
  const groupedBuiltIns = new Set(MENU_SECTION_GROUPS.flatMap((g) => g.categories));

  const groups: MenuSectionGroup[] = MENU_SECTION_GROUPS.map((g) => ({
    groupLabel: g.groupLabel,
    categories: g.categories.filter((slug) => existing.has(slug))
  })).filter((g) => g.categories.length > 0);

  const custom = categories
    .filter((c) => !groupedBuiltIns.has(c.slug) && c.slug !== "other")
    .map((c) => c.slug);
  if (custom.length > 0) {
    groups.push({ groupLabel: CUSTOM_GROUP_LABEL, categories: custom });
  }
  return groups;
}

/** Uppercase display labels per slug ("RICE & CHICKEN"), with the built-in map as fallback. */
export function buildCategoryLabels(categories: MenuCategory[]): Record<string, string> {
  const labels: Record<string, string> = { ...CATEGORY_LABELS };
  for (const c of categories) labels[c.slug] = c.label.toUpperCase();
  return labels;
}
