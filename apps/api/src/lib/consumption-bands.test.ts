import { describe, expect, it } from "vitest";

import {
  adjustedQty,
  bandKeyForGuests,
  categoryIncreaseMultiplier,
  consumptionItemValue,
  parseConsumptionBands,
  perPersonRate,
  traysForBandedItem
} from "./consumption-bands";

describe("bandKeyForGuests", () => {
  it("maps guest counts to sheet bands", () => {
    expect(bandKeyForGuests(200)).toBe("200");
    expect(bandKeyForGuests(250)).toBe("200");
    expect(bandKeyForGuests(251)).toBe("251");
    expect(bandKeyForGuests(350)).toBe("301");
    expect(bandKeyForGuests(500)).toBe("451");
  });

  it("returns null outside 200-500", () => {
    expect(bandKeyForGuests(199)).toBeNull();
    expect(bandKeyForGuests(501)).toBeNull();
  });
});

describe("category increase", () => {
  it("1 item = ×1, 2 items = ×1.1, 3+ items = ×1.2", () => {
    expect(categoryIncreaseMultiplier(1)).toBe(1);
    expect(categoryIncreaseMultiplier(2)).toBe(1.1);
    expect(categoryIncreaseMultiplier(3)).toBe(1.2);
    expect(categoryIncreaseMultiplier(4)).toBe(1.2);
    expect(categoryIncreaseMultiplier(9)).toBe(1.2);
  });

  it("adjusted qty follows the sheet (30 → 33 / 36)", () => {
    expect(adjustedQty(30, 1)).toBeCloseTo(30, 6);
    expect(adjustedQty(30, 2)).toBeCloseTo(33, 6);
    expect(adjustedQty(30, 3)).toBeCloseTo(36, 6);
    expect(adjustedQty(30, 4)).toBeCloseTo(36, 6);
  });
});

describe("sheet examples (200 guests, price 100)", () => {
  it("3+ items: qty 36 → per person 2.78, value 555.56", () => {
    expect(perPersonRate(100, 30, 4)).toBeCloseTo(2.7778, 3);
    expect(consumptionItemValue(100, 30, 4, 200)).toBe(555.56);
  });

  it("2 items: qty 33 → per person 3.03, value 606.06", () => {
    expect(perPersonRate(100, 30, 2)).toBeCloseTo(3.0303, 3);
    expect(consumptionItemValue(100, 30, 2, 200)).toBe(606.06);
  });

  it("1 item: qty 30 → value 666.67", () => {
    expect(consumptionItemValue(100, 30, 1, 200)).toBe(666.67);
  });

  it("value scales with guest count per person (per-person rate stays fixed)", () => {
    const at200 = consumptionItemValue(100, 30, 4, 200);
    const at400 = consumptionItemValue(100, 30, 4, 400);
    expect(at400 / 400).toBeCloseTo(at200 / 200, 2);
  });

  it("zero qty never divides by zero", () => {
    expect(perPersonRate(100, 0, 1)).toBe(0);
  });
});

describe("parseConsumptionBands", () => {
  it("keeps only valid positive band entries", () => {
    expect(parseConsumptionBands({ "200": 30, "251": "x", "301": 0, "999": 5 })).toEqual({ "200": 30 });
  });

  it("returns null for junk", () => {
    expect(parseConsumptionBands(null)).toBeNull();
    expect(parseConsumptionBands([30])).toBeNull();
    expect(parseConsumptionBands({})).toBeNull();
  });
});

describe("traysForBandedItem", () => {
  const bands = { "200": 30, "251": 40 };

  it("sheet example: 200 guests, 4 items → 5.56 trays", () => {
    expect(traysForBandedItem(bands, 200, 4)!.toFixed(2)).toBe("5.56");
  });

  it("sheet example: 200 guests, 2 items → 6.06 trays", () => {
    expect(traysForBandedItem(bands, 200, 2)!.toFixed(2)).toBe("6.06");
  });

  it("returns null when band or item data is missing", () => {
    expect(traysForBandedItem(bands, 350, 1)).toBeNull(); // 301 band not set
    expect(traysForBandedItem(null, 200, 1)).toBeNull();
    expect(traysForBandedItem(bands, 600, 1)).toBeNull();
  });
});

import { DEFAULT_INCREMENT_CHART, parseIncrementChart } from "./consumption-bands";

describe("increment chart", () => {
  it("defaults to 100 / 110 / 120 when nothing is stored", () => {
    expect(parseIncrementChart(null)).toEqual(DEFAULT_INCREMENT_CHART);
    expect(parseIncrementChart({})).toEqual(DEFAULT_INCREMENT_CHART);
  });

  it("keeps valid stored percents and falls back per key when out of range", () => {
    expect(parseIncrementChart({ one: 100, two: 115, threePlus: 999 })).toEqual({
      one: 100,
      two: 115,
      threePlus: 120
    });
  });

  it("uses the caterer's chart for the multiplier", () => {
    const chart = { one: 100, two: 125, threePlus: 150 };
    expect(traysForBandedItem({ "200": 30 }, 240, 2, chart)!.toFixed(2)).toBe((240 / 37.5).toFixed(2));
    expect(traysForBandedItem({ "200": 30 }, 240, 3, chart)!.toFixed(2)).toBe((240 / 45).toFixed(2));
    expect(traysForBandedItem({ "200": 30 }, 240, 1, chart)!.toFixed(2)).toBe("8.00");
  });
});
