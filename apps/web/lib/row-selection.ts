/** Pure selection helpers. `ids` is the full filtered list, not just the visible page. */

export function toggleOne(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** If every id is already selected, clears the selection. Otherwise selects all ids. */
export function toggleAll(selected: ReadonlySet<string>, ids: readonly string[]): Set<string> {
  const everyChecked = ids.length > 0 && ids.every((id) => selected.has(id));
  return everyChecked ? new Set() : new Set(ids);
}

/** Keeps only the ids that are in the current list, in list order. */
export function selectedWithin(selected: ReadonlySet<string>, ids: readonly string[]): string[] {
  return ids.filter((id) => selected.has(id));
}
