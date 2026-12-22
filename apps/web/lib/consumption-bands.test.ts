import { describe, expect, it } from "vitest";

import { bandedPerPerson, bandKeyForGuests } from "./consumption-bands";

const bands = { "200": 30 };

describe("web consumption preview", () => {
  it("maps guests to bands", () => {
    expect(bandKeyForGuests(200)).toBe("200");
    expect(bandKeyForGuests(501)).toBeNull();
  });

  it("sheet example: 200 guests, 4 items → 2.78 per person", () => {
    expect(bandedPerPerson(100, bands, 200, 4)!.toFixed(2)).toBe("2.78");
  });

  it("sheet example: 200 guests, 2 items → 3.03 per person", () => {
    expect(bandedPerPerson(100, bands, 200, 2)!.toFixed(2)).toBe("3.03");
  });

  it("null when no band for guest count", () => {
    expect(bandedPerPerson(100, bands, 300, 1)).toBeNull();
  });
});
