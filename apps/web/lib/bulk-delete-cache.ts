// Bookings rows use `eventId`; leads and events rows use `id`.
export type ListRow = { id?: string; eventId?: string };

export function listRowId(row: ListRow): string {
  return row.id ?? row.eventId ?? "";
}

/**
 * Removes deleted rows from a cached list. Supports a plain array and the
 * `{ items, total }` shape. Unknown shapes are returned untouched.
 */
export function removeIdsFromListData(data: unknown, ids: Iterable<string>): unknown {
  const idSet = new Set(ids);
  if (idSet.size === 0) return data;

  if (Array.isArray(data)) {
    return data.filter((row: ListRow) => !idSet.has(listRowId(row)));
  }
  if (data && typeof data === "object" && "items" in data) {
    const current = data as { items: ListRow[]; total?: number };
    if (!Array.isArray(current.items)) return data;
    const items = current.items.filter((row) => !idSet.has(listRowId(row)));
    const removed = current.items.length - items.length;
    return {
      ...current,
      items,
      total:
        typeof current.total === "number" ? Math.max(0, current.total - removed) : current.total
    };
  }
  return data;
}
