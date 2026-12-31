import { describe, expect, it } from "vitest";

import type { MenuCategory } from "@/lib/menu-categories";
import { menuItemsForPackageItem } from "@/lib/package-item-categories";

const categories: MenuCategory[] = [
  { id: "appetizer", slug: "appetizer", label: "Appetizers", isBuiltIn: true, sortOrder: 1 },
  { id: "rice-chicken", slug: "rice_chicken", label: "Rice & Chicken", isBuiltIn: true, sortOrder: 2 },
  { id: "rice-mutton", slug: "rice_mutton", label: "Rice & Mutton", isBuiltIn: true, sortOrder: 3 },
  { id: "starters", slug: "starters", label: "Starters", isBuiltIn: false, sortOrder: 4 }
];

const menuItem = (id: string, category: string, name: string) => ({
  id,
  catererId: "caterer",
  category,
  name,
  defaultPrice: null,
  defaultUnit: "per_head" as const,
  usageCount: 0,
  isDefault: false
});

describe("menuItemsForPackageItem", () => {
  const menuItemsByCategory = {
    appetizer: [menuItem("samosa", "appetizer", "Samosa")],
    rice_chicken: [menuItem("chicken-rice", "rice_chicken", "Chicken Biryani")],
    rice_mutton: [menuItem("mutton-rice", "rice_mutton", "Mutton Biryani")],
    starters: [menuItem("rolls", "starters", "Spring Rolls")]
  };

  it("resolves descriptive variants of built-in package labels", () => {
    expect(
      menuItemsForPackageItem(
        "Appetizer (Veg or Non Veg) (Pick One)",
        categories,
        menuItemsByCategory
      ).map((item) => item.id)
    ).toEqual(["samosa"]);
  });

  it("combines matching rice categories for a simplified Rice slot", () => {
    expect(
      menuItemsForPackageItem("Rice", categories, menuItemsByCategory).map((item) => item.id)
    ).toEqual(["chicken-rice", "mutton-rice"]);
  });

  it("resolves package labels using a caterer's renamed category", () => {
    expect(
      menuItemsForPackageItem("Starters (choose one)", categories, menuItemsByCategory).map(
        (item) => item.id
      )
    ).toEqual(["rolls"]);
  });
});
