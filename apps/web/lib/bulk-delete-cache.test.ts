import { describe, expect, it } from "vitest";

import { listRowId, removeIdsFromListData } from "./bulk-delete-cache";
import { selectedWithin, toggleAll, toggleOne } from "./row-selection";

describe("listRowId", () => {
  it("uses id for leads and events rows", () => {
    expect(listRowId({ id: "e1" })).toBe("e1");
  });

  it("falls back to eventId for bookings rows", () => {
    expect(listRowId({ eventId: "e2" })).toBe("e2");
  });

  it("prefers id when both are present", () => {
    expect(listRowId({ id: "a", eventId: "b" })).toBe("a");
  });

  it("returns empty string when neither is present", () => {
    expect(listRowId({})).toBe("");
  });
});

describe("removeIdsFromListData", () => {
  const rows = [{ id: "e1" }, { id: "e2" }, { id: "e3" }];

  it("removes matching rows from a plain array", () => {
    expect(removeIdsFromListData(rows, ["e2"])).toEqual([{ id: "e1" }, { id: "e3" }]);
  });

  it("removes matching rows from the {items, total} shape and decrements total", () => {
    const data = { items: rows, total: 3, page: 1 };
    expect(removeIdsFromListData(data, ["e1", "e3"])).toEqual({
      items: [{ id: "e2" }],
      total: 1,
      page: 1
    });
  });

  it("removes bookings rows keyed by eventId", () => {
    const bookings = [{ eventId: "b1" }, { eventId: "b2" }];
    expect(removeIdsFromListData(bookings, ["b1"])).toEqual([{ eventId: "b2" }]);
  });

  it("leaves unrelated rows untouched", () => {
    expect(removeIdsFromListData(rows, ["nope"])).toEqual(rows);
  });

  it("returns the same reference when no ids are given", () => {
    expect(removeIdsFromListData(rows, [])).toBe(rows);
  });

  it("handles an empty cached list", () => {
    expect(removeIdsFromListData([], ["e1"])).toEqual([]);
    expect(removeIdsFromListData({ items: [], total: 0 }, ["e1"])).toEqual({
      items: [],
      total: 0
    });
  });

  it("never sets total below zero when the cache total is stale", () => {
    const data = { items: rows, total: 1 };
    const out = removeIdsFromListData(data, ["e1", "e2", "e3"]) as { total: number };
    expect(out.total).toBe(0);
  });

  it("removes every row when all are selected", () => {
    const data = { items: rows, total: 3 };
    expect(removeIdsFromListData(data, ["e1", "e2", "e3"])).toEqual({ items: [], total: 0 });
  });

  it("does not mutate the original cached data", () => {
    const data = { items: [...rows], total: 3 };
    removeIdsFromListData(data, ["e1"]);
    expect(data.items).toHaveLength(3);
    expect(data.total).toBe(3);
  });

  it("returns unknown shapes unchanged (undefined, null, object without items)", () => {
    expect(removeIdsFromListData(undefined, ["e1"])).toBeUndefined();
    expect(removeIdsFromListData(null, ["e1"])).toBeNull();
    const other = { stats: 1 };
    expect(removeIdsFromListData(other, ["e1"])).toBe(other);
  });

  it("returns the object unchanged when items is not an array", () => {
    const weird = { items: "nope", total: 2 };
    expect(removeIdsFromListData(weird, ["e1"])).toBe(weird);
  });

  it("accepts any iterable of ids, including a Set", () => {
    expect(removeIdsFromListData(rows, new Set(["e1"]))).toEqual([{ id: "e2" }, { id: "e3" }]);
  });
});

describe("row selection helpers", () => {
  const ids = ["a", "b", "c"];

  it("toggleOne adds then removes an id", () => {
    const once = toggleOne(new Set(), "a");
    expect([...once]).toEqual(["a"]);
    expect([...toggleOne(once, "a")]).toEqual([]);
  });

  it("toggleOne does not mutate its input", () => {
    const input = new Set(["a"]);
    toggleOne(input, "b");
    expect([...input]).toEqual(["a"]);
  });

  it("toggleAll selects every id across the full list when none are selected", () => {
    expect([...toggleAll(new Set(), ids)]).toEqual(ids);
  });

  it("toggleAll selects the rest when only some are selected (indeterminate → all)", () => {
    expect([...toggleAll(new Set(["b"]), ids)].sort()).toEqual(["a", "b", "c"]);
  });

  it("toggleAll clears everything when all are already selected", () => {
    expect([...toggleAll(new Set(ids), ids)]).toEqual([]);
  });

  it("toggleAll on an empty list selects nothing and keeps prior selection cleared", () => {
    expect([...toggleAll(new Set(["x"]), [])]).toEqual([]);
  });

  it("selection survives when a previously selected id is no longer in the list", () => {
    // Hidden ids (e.g. filtered out) must not be counted as selected rows.
    const selected = new Set(["a", "gone"]);
    expect(selectedWithin(selected, ids)).toEqual(["a"]);
  });

  it("selectedWithin keeps list order, not selection insertion order", () => {
    expect(selectedWithin(new Set(["c", "a"]), ids)).toEqual(["a", "c"]);
  });
});
