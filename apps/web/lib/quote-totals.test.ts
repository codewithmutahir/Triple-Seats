import { describe, expect, it } from "vitest";

import {
  calculateQuoteTotals,
  formatTaxRatePercent,
  getActiveTier,
  isGuestDrivenUnit,
  lineItemTotal,
  normalizeLineQuantity,
  packageLineTotal,
  resolveQuantityOnUpdate,
  tiersEqual,
  tiersForCustomerType
} from "./quote-totals";

const b2cTiers = [
  { minGuests: 50, maxGuests: 99, pricePerHead: 28, customerType: "b2c" as const },
  { minGuests: 100, maxGuests: null, pricePerHead: 24, customerType: "b2c" as const }
];

const mixedTiers = [
  ...b2cTiers,
  { minGuests: 50, maxGuests: null, pricePerHead: 22, customerType: "b2b" as const }
];

describe("formatTaxRatePercent", () => {
  it("formats 8.75% without trailing zeros noise", () => {
    expect(formatTaxRatePercent(0.0875)).toBe("8.75");
  });

  it("formats whole percents cleanly", () => {
    expect(formatTaxRatePercent(0.08)).toBe("8");
  });
});

describe("getActiveTier", () => {
  it("returns null for empty tiers or non-positive guests", () => {
    expect(getActiveTier([], 100)).toBeNull();
    expect(getActiveTier(b2cTiers, 0)).toBeNull();
  });

  it("picks matching guest band", () => {
    expect(getActiveTier(b2cTiers, 75)?.pricePerHead).toBe(28);
    expect(getActiveTier(b2cTiers, 150)?.pricePerHead).toBe(24);
  });

  it("filters by customer type", () => {
    expect(getActiveTier(mixedTiers, 80, "b2b")?.pricePerHead).toBe(22);
    expect(getActiveTier(mixedTiers, 80, "b2c")?.pricePerHead).toBe(28);
  });
});

describe("tiersForCustomerType / tiersEqual", () => {
  it("returns matching customer pool", () => {
    expect(tiersForCustomerType(mixedTiers, "b2b")).toHaveLength(1);
    expect(tiersForCustomerType(mixedTiers, "b2c")).toHaveLength(2);
  });

  it("compares tiers by band and price", () => {
    expect(tiersEqual(b2cTiers[0]!, b2cTiers[0]!)).toBe(true);
    expect(tiersEqual(b2cTiers[0]!, b2cTiers[1]!)).toBe(false);
  });
});

describe("lineItemTotal / packageLineTotal", () => {
  it("computes per_head against guest count (quantity is always 1 for per_head)", () => {
    expect(
      lineItemTotal({ unitPrice: 10, quantity: 1, unitType: "per_head" }, 50)
    ).toBe(500);
  });

  it("uses appliedTier for tiered_per_head", () => {
    expect(
      lineItemTotal(
        { unitPrice: 99, quantity: 1, unitType: "tiered_per_head", appliedTier: 25 },
        40
      )
    ).toBe(1000);
  });

  it("coerces equipment per_head to per_piece", () => {
    expect(
      lineItemTotal(
        { unitPrice: 15, quantity: 4, unitType: "per_head", category: "equipment" },
        100
      )
    ).toBe(60);
  });

  it("computes package line from tier", () => {
    expect(packageLineTotal(b2cTiers[1]!, 120, 1)).toBe(2880);
    expect(packageLineTotal(null, 120)).toBe(0);
  });
});

describe("per-head guest-driven quantity", () => {
  it("detects guest-driven units (food per_head only)", () => {
    expect(isGuestDrivenUnit("per_head", "food")).toBe(true);
    expect(isGuestDrivenUnit("per_head", "equipment")).toBe(false);
    expect(isGuestDrivenUnit("flat", "food")).toBe(false);
    expect(isGuestDrivenUnit("by_tray", "food")).toBe(false);
  });

  it("stores quantity 1 for per_head and keeps manual qty for others", () => {
    expect(normalizeLineQuantity("per_head", 34, "food")).toBe(1);
    expect(normalizeLineQuantity("per_head", 0, "food")).toBe(1);
    expect(normalizeLineQuantity("per_head", 3, "equipment")).toBe(3);
    expect(normalizeLineQuantity("by_tray", 3, "food")).toBe(3);
    expect(normalizeLineQuantity("flat", -2, "labor")).toBe(0);
    expect(normalizeLineQuantity("flat", Number.NaN, "labor")).toBe(1);
  });

  it("total = price x guests, ignoring any legacy stored quantity", () => {
    expect(lineItemTotal({ unitPrice: 45, quantity: 1, unitType: "per_head", category: "food" }, 34)).toBe(1530);
    // legacy row: quantity 34 manually entered earlier must not double count
    expect(lineItemTotal({ unitPrice: 45, quantity: 34, unitType: "per_head", category: "food" }, 34)).toBe(1530);
  });

  it("guest count 0 gives 0 total for per_head", () => {
    expect(lineItemTotal({ unitPrice: 45, quantity: 1, unitType: "per_head", category: "food" }, 0)).toBe(0);
  });

  it("resolves quantity on update", () => {
    const perHead = { unitType: "per_head", category: "food" };
    const flat = { unitType: "flat", category: "food", quantity: 3 };

    // edit qty on per-head row -> forced 1
    expect(resolveQuantityOnUpdate(perHead, { quantity: 34 })).toBe(1);
    // switch flat -> per_head -> 1
    expect(resolveQuantityOnUpdate(flat, { unitType: "per_head" })).toBe(1);
    // switch per_head -> flat without qty -> reset to 1
    expect(resolveQuantityOnUpdate(perHead, { unitType: "flat" })).toBe(1);
    // switch per_head -> flat with explicit qty -> use it
    expect(resolveQuantityOnUpdate(perHead, { unitType: "flat", quantity: 4 })).toBe(4);
    // flat row qty edit works
    expect(resolveQuantityOnUpdate(flat, { quantity: 5 })).toBe(5);
    // unrelated patch leaves quantity alone
    expect(resolveQuantityOnUpdate(flat, { unitPrice: 10 })).toBeUndefined();
    // equipment per_head is per_piece -> manual qty allowed
    expect(
      resolveQuantityOnUpdate({ unitType: "per_piece", category: "equipment" }, { quantity: 6 })
    ).toBe(6);
  });
});

describe("calculateQuoteTotals", () => {
  it("sums line items and applies tax + deposit", () => {
    const totals = calculateQuoteTotals(
      [
        { unitPrice: 10, quantity: 1, unitType: "flat" },
        { unitPrice: 5, quantity: 2, unitType: "per_piece" }
      ],
      0.1,
      0.5,
      10
    );

    expect(totals.subtotal).toBe(20);
    expect(totals.tax).toBe(2);
    expect(totals.grandTotal).toBe(22);
    expect(totals.deposit).toBe(11);
    expect(totals.balance).toBe(11);
  });

  it("uses default 8.75% tax style numbers", () => {
    const totals = calculateQuoteTotals(
      [{ unitPrice: 100, quantity: 1, unitType: "flat" }],
      0.0875,
      0.5,
      0
    );
    expect(totals.subtotal).toBe(100);
    expect(totals.tax).toBeCloseTo(8.75);
    expect(totals.grandTotal).toBeCloseTo(108.75);
  });
});
