import { describe, expect, it, vi } from "vitest";

vi.mock("@tripeseats/database", () => ({ prisma: {} }));

import {
  BUILT_IN_CATEGORIES,
  isValidCategorySlug,
  slugifyCategoryLabel
} from "./menu-categories";

describe("slugifyCategoryLabel", () => {
  it("turns a typed name into a stable slug", () => {
    expect(slugifyCategoryLabel("Chicken Tikka 2")).toBe("chicken_tikka_2");
    expect(slugifyCategoryLabel("  Event Snacks  ")).toBe("event_snacks");
    expect(slugifyCategoryLabel("Rice & Chicken")).toBe("rice_and_chicken");
    expect(slugifyCategoryLabel("Hi-Tea!!")).toBe("hi_tea");
  });

  it("returns null when nothing usable is left", () => {
    expect(slugifyCategoryLabel("   ")).toBeNull();
    expect(slugifyCategoryLabel("!!!")).toBeNull();
    expect(slugifyCategoryLabel("---")).toBeNull();
  });

  it("caps length at 40 chars and never ends with an underscore", () => {
    const slug = slugifyCategoryLabel("a".repeat(30) + " " + "b".repeat(30))!;
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith("_")).toBe(false);
  });

  it("produces only valid stored slugs", () => {
    for (const label of ["Desi Chaat", "BBQ Night", "Snacks #1"]) {
      expect(isValidCategorySlug(slugifyCategoryLabel(label))).toBe(true);
    }
  });
});

describe("isValidCategorySlug", () => {
  it("accepts well-formed slugs", () => {
    expect(isValidCategorySlug("appetizer")).toBe(true);
    expect(isValidCategorySlug("event_snacks_2")).toBe(true);
  });

  it("rejects bad input", () => {
    expect(isValidCategorySlug("")).toBe(false);
    expect(isValidCategorySlug("Has Spaces")).toBe(false);
    expect(isValidCategorySlug("_leading")).toBe(false);
    expect(isValidCategorySlug("x".repeat(41))).toBe(false);
    expect(isValidCategorySlug(42)).toBe(false);
    expect(isValidCategorySlug(null)).toBe(false);
  });
});

describe("BUILT_IN_CATEGORIES", () => {
  it("keeps the 15 original slugs (quote logic depends on equipment/labor/delivery)", () => {
    const slugs = BUILT_IN_CATEGORIES.map((c) => c.slug);
    expect(slugs).toHaveLength(15);
    expect(new Set(slugs).size).toBe(15);
    for (const special of ["equipment", "labor", "delivery", "appetizer", "other"]) {
      expect(slugs).toContain(special);
    }
  });

  it("every built-in slug is a valid stored slug", () => {
    for (const c of BUILT_IN_CATEGORIES) {
      expect(isValidCategorySlug(c.slug)).toBe(true);
    }
  });
});
