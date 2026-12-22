import { describe, expect, it } from "vitest";

import {
  buildCategoryLabels,
  buildMenuSectionGroups,
  buildMenuSections,
  CUSTOM_GROUP_LABEL,
  type MenuCategory
} from "./menu-categories";

const builtIn = (slug: string, label: string, sortOrder: number): MenuCategory => ({
  id: `mc_${slug}`,
  slug,
  label,
  isBuiltIn: true,
  sortOrder
});

const custom = (slug: string, label: string, sortOrder: number): MenuCategory => ({
  id: `mc_${slug}`,
  slug,
  label,
  isBuiltIn: false,
  sortOrder
});

const LIST: MenuCategory[] = [
  builtIn("appetizer", "Appetizers", 1),
  builtIn("veg_gravy", "Veg Gravy", 2),
  builtIn("rice_chicken", "Rice & Chicken", 3),
  builtIn("bbq", "BBQ", 4),
  builtIn("dessert", "Desserts", 5),
  builtIn("equipment", "Equipment", 6),
  builtIn("labor", "Labor & Staffing", 7),
  builtIn("other", "Other", 8),
  custom("event_snacks", "Event Snacks", 9)
];

describe("buildMenuSections", () => {
  it("keeps the caterer's order and uses the caterer's label", () => {
    const sections = buildMenuSections(LIST);
    expect(sections.map((s) => s.category)).toEqual(LIST.map((c) => c.slug));
    expect(sections[0]!.label).toBe("Appetizers");
  });

  it("keeps built-in styling and gives custom categories the default styling", () => {
    const sections = buildMenuSections(LIST);
    const appetizer = sections.find((s) => s.category === "appetizer")!;
    const snacks = sections.find((s) => s.category === "event_snacks")!;
    expect(appetizer.borderClass).toBe("border-l-amber-500");
    expect(snacks.borderClass).toBe("border-l-slate-400");
    expect(snacks.emptyMessage).toBe("No Event Snacks items yet — add from suggestions above");
  });

  it("uses a renamed built-in label", () => {
    const renamed = buildMenuSections([builtIn("appetizer", "Starters", 1)]);
    expect(renamed[0]!.label).toBe("Starters");
  });
});

describe("buildMenuSectionGroups", () => {
  it("keeps built-in groups and only the categories that exist", () => {
    const groups = buildMenuSectionGroups(LIST);
    const starters = groups.find((g) => g.groupLabel === "Starters");
    expect(starters?.categories).toEqual(["appetizer"]);
    // "sides" group had no side_items in this list, so it is dropped.
    expect(groups.find((g) => g.groupLabel === "Sides")).toBeUndefined();
  });

  it("puts every custom category in one Custom group, and never 'other'", () => {
    const groups = buildMenuSectionGroups(LIST);
    const custom = groups.find((g) => g.groupLabel === CUSTOM_GROUP_LABEL);
    expect(custom?.categories).toEqual(["event_snacks"]);
    expect(groups.flatMap((g) => g.categories)).not.toContain("other");
  });

  it("adds no Custom group when there are no custom categories", () => {
    const groups = buildMenuSectionGroups(LIST.filter((c) => c.isBuiltIn));
    expect(groups.find((g) => g.groupLabel === CUSTOM_GROUP_LABEL)).toBeUndefined();
  });
});

describe("buildCategoryLabels", () => {
  it("returns uppercase labels for caterer categories and keeps built-in fallbacks", () => {
    const labels = buildCategoryLabels(LIST);
    expect(labels.event_snacks).toBe("EVENT SNACKS");
    expect(labels.rice_chicken).toBe("RICE & CHICKEN");
    expect(labels.equipment).toBe("EQUIPMENT");
  });
});
