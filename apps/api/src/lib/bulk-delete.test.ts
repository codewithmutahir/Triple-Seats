import { describe, expect, it } from "vitest";

import {
  BULK_DELETE_MAX_IDS,
  bulkDeleteBodySchema,
  normalizeBulkDeleteIds
} from "./bulk-delete";

describe("bulkDeleteBodySchema", () => {
  it("accepts a single id", () => {
    const r = bulkDeleteBodySchema.safeParse({ ids: ["evt_1"] });
    expect(r.success).toBe(true);
  });

  it("accepts exactly the max number of ids", () => {
    const ids = Array.from({ length: BULK_DELETE_MAX_IDS }, (_, i) => `id_${i}`);
    expect(bulkDeleteBodySchema.safeParse({ ids }).success).toBe(true);
  });

  it("rejects more than the max number of ids", () => {
    const ids = Array.from({ length: BULK_DELETE_MAX_IDS + 1 }, (_, i) => `id_${i}`);
    expect(bulkDeleteBodySchema.safeParse({ ids }).success).toBe(false);
  });

  it("rejects an empty ids array", () => {
    expect(bulkDeleteBodySchema.safeParse({ ids: [] }).success).toBe(false);
  });

  it("rejects a missing ids key", () => {
    expect(bulkDeleteBodySchema.safeParse({}).success).toBe(false);
  });

  it("rejects a non-array ids value", () => {
    expect(bulkDeleteBodySchema.safeParse({ ids: "evt_1" }).success).toBe(false);
    expect(bulkDeleteBodySchema.safeParse({ ids: { 0: "evt_1" } }).success).toBe(false);
  });

  it("rejects null or undefined body", () => {
    expect(bulkDeleteBodySchema.safeParse(null).success).toBe(false);
    expect(bulkDeleteBodySchema.safeParse(undefined).success).toBe(false);
  });

  it("rejects non-string items", () => {
    expect(bulkDeleteBodySchema.safeParse({ ids: [123] }).success).toBe(false);
    expect(bulkDeleteBodySchema.safeParse({ ids: [null] }).success).toBe(false);
    expect(bulkDeleteBodySchema.safeParse({ ids: [{ id: "x" }] }).success).toBe(false);
  });

  it("rejects empty and whitespace-only ids", () => {
    expect(bulkDeleteBodySchema.safeParse({ ids: [""] }).success).toBe(false);
    expect(bulkDeleteBodySchema.safeParse({ ids: ["   "] }).success).toBe(false);
  });

  it("trims surrounding whitespace from ids", () => {
    const r = bulkDeleteBodySchema.safeParse({ ids: ["  evt_1 "] });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.ids).toEqual(["evt_1"]);
  });

  it("rejects an id longer than 64 characters", () => {
    expect(bulkDeleteBodySchema.safeParse({ ids: ["a".repeat(65)] }).success).toBe(false);
    expect(bulkDeleteBodySchema.safeParse({ ids: ["a".repeat(64)] }).success).toBe(true);
  });

  it("strips unknown extra keys instead of failing", () => {
    const r = bulkDeleteBodySchema.safeParse({ ids: ["evt_1"], catererId: "other" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toEqual({ ids: ["evt_1"] });
  });
});

describe("normalizeBulkDeleteIds", () => {
  it("removes duplicates and keeps first-seen order", () => {
    expect(normalizeBulkDeleteIds(["b", "a", "b", "a", "c"])).toEqual(["b", "a", "c"]);
  });

  it("returns the same ids when there are no duplicates", () => {
    expect(normalizeBulkDeleteIds(["a", "b"])).toEqual(["a", "b"]);
  });
});
