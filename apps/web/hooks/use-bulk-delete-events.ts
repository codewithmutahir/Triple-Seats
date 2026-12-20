"use client";

import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { removeIdsFromListData } from "@/lib/bulk-delete-cache";
import { queryKeys } from "@/lib/query-keys";

// Leads, bookings and events all read the same events table, so one delete updates all three lists.
const LIST_PREFIXES: QueryKey[] = [
  ["leads", "list"],
  ["bookings", "list"],
  ["events", "list"]
];

type Snapshot = Array<[QueryKey, unknown]>;

export function useBulkDeleteEvents() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (ids: string[]) => api.events.bulkDelete(ids),

    onMutate: async (ids) => {
      await Promise.all(LIST_PREFIXES.map((key) => qc.cancelQueries({ queryKey: key })));

      const snapshot: Snapshot = [];
      for (const prefix of LIST_PREFIXES) {
        for (const [key, data] of qc.getQueriesData({ queryKey: prefix })) {
          snapshot.push([key, data]);
          qc.setQueryData(key, removeIdsFromListData(data, ids));
        }
      }
      return { snapshot };
    },

    onError: (err, _ids, ctx) => {
      ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data));
      const detail = err instanceof ApiError && err.message ? ` ${err.message}` : "";
      toast.error(`Delete failed. Changes reverted.${detail}`);
    },

    onSuccess: (result, ids) => {
      ids.forEach((id) => qc.removeQueries({ queryKey: queryKeys.events.detail(id) }));
      void qc.invalidateQueries({ queryKey: queryKeys.bookings.stats() });
      void qc.invalidateQueries({ queryKey: queryKeys.events.stats() });
      void qc.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      toast.success(
        result.deleted === 1 ? "1 record deleted" : `${result.deleted} records deleted`
      );
    }
  });
}
