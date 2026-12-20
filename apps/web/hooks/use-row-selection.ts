"use client";

import { useCallback, useMemo, useState } from "react";

import { selectedWithin, toggleAll, toggleOne } from "@/lib/row-selection";

/**
 * Row selection for list tables. `ids` is the full filtered list (all pages),
 * so "select all" means every matching row, not just the visible page.
 */
export function useRowSelection(ids: string[]) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const selectedIds = useMemo(() => selectedWithin(selected, ids), [ids, selected]);
  const allChecked = ids.length > 0 && selectedIds.length === ids.length;
  const someChecked = selectedIds.length > 0 && !allChecked;

  const toggle = useCallback((id: string) => setSelected((prev) => toggleOne(prev, id)), []);
  const toggleAllIds = useCallback(() => setSelected((prev) => toggleAll(prev, ids)), [ids]);
  const clear = useCallback(() => setSelected(new Set()), []);

  return {
    selectedIds,
    selectedCount: selectedIds.length,
    isSelected: (id: string) => selected.has(id),
    allChecked,
    someChecked,
    toggle,
    toggleAll: toggleAllIds,
    clear
  };
}
