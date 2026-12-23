import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { usePermissions } from "@/hooks/use-permissions";
import { api } from "@/lib/api";
import { DEFAULT_INCREMENT_CHART, type IncrementChart } from "@/lib/consumption-bands";
import { denyMutation, handleMutationError } from "@/lib/mutation-guard";
import { queryKeys } from "@/lib/query-keys";

/** Caterer's increment chart (100 / 110 / 120 unless changed). Shared by Settings and the quote builder. */
export function useConsumptionIncrementsQuery() {
  return useQuery({
    queryKey: queryKeys.consumptionSettings(),
    queryFn: async () => (await api.consumptionSettings.get()).increments,
    staleTime: 5 * 60_000,
    placeholderData: DEFAULT_INCREMENT_CHART
  });
}

export function useUpdateConsumptionIncrementsMutation() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canWrite = can("settings:write");
  const key = queryKeys.consumptionSettings();

  return useMutation({
    mutationFn: (increments: IncrementChart) => api.consumptionSettings.update(increments),
    onMutate: async (increments) => {
      if (!canWrite) return denyMutation();
      await qc.cancelQueries({ queryKey: key });
      const snapshot = qc.getQueryData<IncrementChart>(key);
      qc.setQueryData<IncrementChart>(key, increments);
      return { snapshot };
    },
    onSuccess: (result) => {
      qc.setQueryData<IncrementChart>(key, result.increments);
      // Quote totals depend on the chart; refresh open quote builders.
      void qc.invalidateQueries({ queryKey: queryKeys.quotes.all });
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(key, ctx.snapshot);
      handleMutationError(err, ctx, "Could not save the increment chart");
    }
  });
}
