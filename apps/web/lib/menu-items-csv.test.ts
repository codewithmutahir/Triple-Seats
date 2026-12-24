import { describe, expect, it } from "vitest";

import type { MenuCategory } from "@/lib/menu-categories";

import {
  buildCsv,
  buildImportPreview,
  buildMenuItemsExportRows,
  parseCsv
} from "./menu-items-csv";

const categories: MenuCategory[] = [
  { id: "1", slug: "appetizer", label: "Appetizers", isBuiltIn: true, sortOrder: 1 },
  { id: "2", slug: "event_snacks", label: "Event Snacks", isBuiltIn: false, sortOrder: 16 }
];

describe("parseCsv", () => {
  it("handles quoted commas, escaped quotes, CRLF and BOM", () => {
    const text = '\uFEFFCategory,Item Name\r\nAppetizers,"Samosa, large"\r\nAppetizers,"Say ""hi"""\r\n';
    expect(parseCsv(text)).toEqual([
      ["Category", "Item Name"],
      ["Appetizers", "Samosa, large"],
      ["Appetizers", 'Say "hi"']
    ]);
  });

  it("drops blank lines", () => {
    expect(parseCsv("a,b\n\n,\nc,d")).toEqual([
      ["a", "b"],
      ["c", "d"]
    ]);
  });
});

describe("buildCsv + export rows", () => {
  it("escapes cells that contain commas or quotes", () => {
    const csv = buildCsv([["Appetizers", 'Tikka, "spicy"', "5.00", "per_head"]]);
    expect(csv).toContain('Appetizers,"Tikka, ""spicy""",5.00,per_head');
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });

  it("exports in category order with label and raw unit", () => {
    const rows = buildMenuItemsExportRows(
      {
        event_snacks: [{ category: "event_snacks", name: "Chips", defaultPrice: null, defaultUnit: "flat" }],
        appetizer: [{ category: "appetizer", name: "Samosa", defaultPrice: 2.5, defaultUnit: "per_head" }]
      },
      categories
    );
    expect(rows).toEqual([
      ["Appetizers", "Samosa", "2.50", "per_head"],
      ["Event Snacks", "Chips", "", "flat"]
    ]);
  });

  it("neutralizes formula-like cells on export and restores them on import", () => {
    const rows = buildMenuItemsExportRows(
      { appetizer: [{ category: "appetizer", name: "=HYPERLINK(\"x\")", defaultPrice: 1, defaultUnit: "flat" }] },
      categories
    );
    expect(rows[0][1]).toBe("'=HYPERLINK(\"x\")");
    const preview = buildImportPreview(buildCsv(rows), categories, []);
    expect(preview.rows[0].payload?.name).toBe('=HYPERLINK("x")');
  });

  it("does not touch normal names with a leading apostrophe on import", () => {
    const preview = buildImportPreview("Category,Item Name\nAppetizers,'Twas Chips", categories, []);
    expect(preview.rows[0].payload?.name).toBe("'Twas Chips");
  });

  it("flags names with control characters as errors", () => {
    const preview = buildImportPreview("Category,Item Name\nAppetizers,Sam\u0000osa", categories, []);
    expect(preview.rows[0].status).toBe("error");
    expect(preview.rows[0].issues[0]).toMatch(/invalid characters/);
  });

  it("round-trips export back through import without errors", () => {
    const rows = buildMenuItemsExportRows(
      { appetizer: [{ category: "appetizer", name: "Samosa, large", defaultPrice: 2.5, defaultUnit: "by_tray" }] },
      categories
    );
    const preview = buildImportPreview(buildCsv(rows), categories, []);
    expect(preview.fatal).toBeNull();
    expect(preview.counts).toEqual({ ready: 1, skip: 0, error: 0 });
    expect(preview.rows[0].payload).toEqual({
      category: "appetizer",
      name: "Samosa, large",
      defaultPrice: 2.5,
      defaultUnit: "by_tray"
    });
  });
});

describe("buildImportPreview", () => {
  it("lists missing required columns and skips row validation", () => {
    const preview = buildImportPreview("Category,Price\nAppetizers,3", categories, []);
    expect(preview.missingColumns).toEqual(["Item Name"]);
    expect(preview.rows).toHaveLength(0);
    expect(preview.columns.price).toBe(true);
  });

  it("accepts header aliases and an optional-less file (price blank, unit default)", () => {
    const preview = buildImportPreview("category,item,\nEvent Snacks,Chips,", categories, []);
    expect(preview.counts.ready).toBe(1);
    expect(preview.rows[0].payload).toEqual({
      category: "event_snacks",
      name: "Chips",
      defaultPrice: null,
      defaultUnit: "per_head"
    });
  });

  it("flags unknown category, missing name, bad price and bad unit per row", () => {
    const text = [
      "Category,Item Name,Default Price,Unit Type",
      "Desserts,Gulab Jamun,3,per_head",
      "Appetizers,,3,per_head",
      "Appetizers,Samosa,abc,per_head",
      "Appetizers,Pakora,2,per_gram"
    ].join("\n");
    const preview = buildImportPreview(text, categories, []);
    expect(preview.counts.error).toBe(4);
    expect(preview.rows[0].issues[0]).toMatch(/Unknown category/);
    expect(preview.rows[1].issues).toContain("Item Name is required");
    expect(preview.rows[2].issues[0]).toMatch(/Default Price/);
    expect(preview.rows[3].issues[0]).toMatch(/Unit Type/);
    expect(preview.rows.every((r) => r.payload === null)).toBe(true);
  });

  it("marks in-file duplicates as errors and existing catalog items as skip", () => {
    const text = [
      "Category,Item Name",
      "Appetizers,Samosa",
      "appetizers,samosa",
      "Appetizers,Pakora"
    ].join("\n");
    const preview = buildImportPreview(text, categories, [
      { category: "appetizer", name: "Pakora", defaultPrice: 2, defaultUnit: "per_head" }
    ]);
    expect(preview.rows[0].status).toBe("ready");
    expect(preview.rows[1].issues[0]).toMatch(/line 2/);
    expect(preview.rows[2].status).toBe("skip");
    expect(preview.counts).toEqual({ ready: 1, skip: 1, error: 1 });
  });

  it("returns a fatal message for an empty file", () => {
    expect(buildImportPreview("   \n  ", categories, []).fatal).toBe("File is empty.");
  });
});
