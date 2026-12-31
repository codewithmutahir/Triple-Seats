import { describe, expect, it } from "vitest";

import {
  calculateQuoteTotals,
  getActiveTier,
  isGuestDrivenUnit,
  lineItemTotal,
  normalizeLineQuantity,
  remainingBalanceAfterPayments,
  resolveQuantityOnUpdate
} from "./quote-totals";

describe("api per-head guest-driven quantity", () => {
  it("per_head food is guest-driven, equipment is not", () => {
    expect(isGuestDrivenUnit("per_head", "food")).toBe(true);
    expect(isGuestDrivenUnit("per_head", "equipment")).toBe(false);
    expect(isGuestDrivenUnit("flat", "food")).toBe(false);
  });

  it("normalizes stored quantity", () => {
    expect(normalizeLineQuantity("per_head", 34, "food")).toBe(1);
    expect(normalizeLineQuantity("by_tray", 3, "food")).toBe(3);
    expect(normalizeLineQuantity("flat", -1, "labor")).toBe(0);
  });

  it("total ignores legacy quantity on per_head rows", () => {
    expect(lineItemTotal({ unitPrice: 45, quantity: 34, unitType: "per_head", category: "food" }, 34)).toBe(1530);
    expect(lineItemTotal({ unitPrice: 45, quantity: 1, unitType: "per_head", category: "food" }, 0)).toBe(0);
  });

  it("resolves quantity on update (ops + REST share this)", () => {
    expect(resolveQuantityOnUpdate({ unitType: "per_head", category: "food" }, { quantity: 9 })).toBe(1);
    expect(resolveQuantityOnUpdate({ unitType: "flat", category: "food" }, { unitType: "per_head" })).toBe(1);
    expect(resolveQuantityOnUpdate({ unitType: "per_head", category: "food" }, { unitType: "by_tray" })).toBe(1);
    expect(resolveQuantityOnUpdate({ unitType: "flat", category: "food" }, { quantity: 2 })).toBe(2);
    expect(resolveQuantityOnUpdate({ unitType: "flat", category: "food" }, { unitPrice: 5 })).toBeUndefined();
  });
});

describe("api quote-totals", () => {
  it("calculates remaining balance after completed payments", () => {
    expect(remainingBalanceAfterPayments(3980, 3980)).toBe(0);
    expect(remainingBalanceAfterPayments(3980, 1500)).toBe(2480);
    expect(remainingBalanceAfterPayments(3980, 4200)).toBe(0);
  });

  it("matches web calculation for mixed units", () => {
    const totals = calculateQuoteTotals(
      [
        { unitPrice: 20, quantity: 1, unitType: "tiered_per_head", appliedTier: 20 },
        { unitPrice: 50, quantity: 1, unitType: "flat" }
      ],
      0.0875,
      0.5,
      100
    );

    expect(totals.subtotal).toBe(2050);
    expect(totals.tax).toBeCloseTo(179.375);
    expect(totals.grandTotal).toBeCloseTo(2229.375);
    expect(totals.deposit).toBeCloseTo(1114.6875);
  });

  it("selects open-ended tier", () => {
    const tier = getActiveTier(
      [{ minGuests: 200, maxGuests: null, pricePerHead: 18, customerType: "b2c" }],
      250,
      "b2c"
    );
    expect(tier?.pricePerHead).toBe(18);
  });

  it("charges flat items independent of guest count", () => {
    expect(lineItemTotal({ unitPrice: 75, quantity: 2, unitType: "flat" }, 999)).toBe(150);
  });
});

describe("additional per-head item (sheet example: $26.19 fixed rate)", () => {
  const bhelPuri = { unitPrice: 26.19, quantity: 1, unitType: "per_head", category: "appetizer" };

  it("500 guests → 13,095.00 (qty = guest count)", () => {
    expect(lineItemTotal(bhelPuri, 500, "appetizer")).toBeCloseTo(13095, 2);
  });

  it("200 guests → 5,238.00", () => {
    expect(lineItemTotal(bhelPuri, 200, "appetizer")).toBeCloseTo(5238, 2);
  });

  it("total changes when guest count changes", () => {
    const at200 = lineItemTotal(bhelPuri, 200, "appetizer");
    const at500 = lineItemTotal(bhelPuri, 500, "appetizer");
    expect(at500).toBeGreaterThan(at200);
    expect(at500 / 500).toBeCloseTo(26.19, 2);
  });
});
