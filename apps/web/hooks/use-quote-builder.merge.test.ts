import { describe, expect, it } from "vitest";

import { mergeOpsBatchResult } from "./use-quote-builder";

type Line = Record<string, unknown> & { id: string; unitType: string; name: string };

function pkgLine(id: string, price: number): Line {
  return {
    id,
    unitType: "tiered_per_head",
    category: "other",
    name: "Package 3",
    quantity: 1,
    unitPrice: price,
    appliedTier: price,
    packageId: "pkg_3"
  };
}

function builder(lineItems: Line[]) {
  return {
    quote: {
      id: "q1",
      taxRate: 0.0875,
      depositPct: 0.5,
      totalAmount: 0,
      lineItems,
      event: { id: "e1", guestCountEstimate: 350, customerType: "b2c" }
    },
    packages: [],
    menuPreferences: []
  } as never;
}

describe("mergeOpsBatchResult — package add", () => {
  it("keeps the server package row when it replaces the optimistic temp_pkg_ row", () => {
    const old = builder([pkgLine("temp_pkg_123", 21)]);
    const result = {
      revision: 5,
      guestCount: 350,
      quote: {
        id: "q1",
        taxRate: 0.0875,
        depositPct: 0.5,
        totalAmount: 7000,
        lineItems: [pkgLine("real_pkg_1", 21)]
      }
    } as never;

    const merged = mergeOpsBatchResult(old, result);
    const pkgs = merged.quote.lineItems.filter((i) => i.unitType === "tiered_per_head");
    expect(pkgs).toHaveLength(1);
    expect(pkgs[0].id).toBe("real_pkg_1");
  });

  it("does not resurrect a package the user removed (no temp package pending)", () => {
    const old = builder([]);
    const result = {
      revision: 6,
      guestCount: 350,
      quote: { id: "q1", taxRate: 0.0875, depositPct: 0.5, totalAmount: 0, lineItems: [pkgLine("old_pkg", 21)] }
    } as never;

    const merged = mergeOpsBatchResult(old, result);
    expect(merged.quote.lineItems.some((i) => i.unitType === "tiered_per_head")).toBe(false);
  });
});
