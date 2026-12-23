import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { usePermissions } from "@/hooks/use-permissions";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import type { MenuCategory } from "@/lib/menu-categories";
import { denyMutation, handleMutationError } from "@/lib/mutation-guard";
import { queryKeys } from "@/lib/query-keys";

/** Caterer's categories (built-ins + custom), in display order. */
export function useMenuCategoriesQuery() {
  return useQuery({
    queryKey: queryKeys.menuCategories(),
    queryFn: async () => (await api.menuCategories.list()).categories,
    staleTime: 5 * 60_000
  });
}

function useCategoryWriteAccess() {
  const { can } = usePermissions();
  return can("settings:write");
}

/**
 * 409s (duplicate name, category in use) carry a message the caterer needs to see.
 * handleMutationError treats every 409 as a silent quote-ops conflict, so handle these here.
 */
function reportCategoryError(err: unknown, fallback: string) {
  if (err instanceof ApiError && err.status === 409) {
    toast.error(err.message);
    return;
  }
  handleMutationError(err, undefined, fallback);
}

function sortCategories(list: MenuCategory[]): MenuCategory[] {
  return [...list].sort((a, b) => a.sortOrder - b.sortOrder);
}

export function useCreateMenuCategoryMutation() {
  const qc = useQueryClient();
  const canWrite = useCategoryWriteAccess();
  const key = queryKeys.menuCategories();

  return useMutation({
    mutationFn: (label: string) => api.menuCategories.create(label),
    onMutate: async (label) => {
      if (!canWrite) return denyMutation();
      await qc.cancelQueries({ queryKey: key });
      const snapshot = qc.getQueryData<MenuCategory[]>(key);
      const tempId = `temp_${Date.now()}`;
      const nextOrder = Math.max(0, ...(snapshot ?? []).map((c) => c.sortOrder)) + 1;
      qc.setQueryData<MenuCategory[]>(key, (old) =>
        sortCategories([
          ...(old ?? []),
          { id: tempId, slug: "", label, isBuiltIn: false, sortOrder: nextOrder } as MenuCategory
        ])
      );
      return { snapshot, tempId };
    },
    onSuccess: (result, _label, ctx) => {
      // Only swap the temp row for the server row; keep everything else as it is.
      qc.setQueryData<MenuCategory[]>(key, (old) =>
        (old ?? []).map((c) => (c.id === ctx?.tempId ? result.category : c))
      );
    },
    onError: (err, _label, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(key, ctx.snapshot);
      reportCategoryError(err, "Could not add category");
    }
  });
}

export function useRenameMenuCategoryMutation() {
  const qc = useQueryClient();
  const canWrite = useCategoryWriteAccess();
  const key = queryKeys.menuCategories();

  return useMutation({
    mutationFn: ({ id, label }: { id: string; label: string }) => api.menuCategories.rename(id, label),
    onMutate: async ({ id, label }) => {
      if (!canWrite) return denyMutation();
      await qc.cancelQueries({ queryKey: key });
      const snapshot = qc.getQueryData<MenuCategory[]>(key);
      qc.setQueryData<MenuCategory[]>(key, (old) =>
        (old ?? []).map((c) => (c.id === id ? { ...c, label } : c))
      );
      return { snapshot };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(key, ctx.snapshot);
      reportCategoryError(err, "Could not rename category");
    }
  });
}

export function useDeleteMenuCategoryMutation() {
  const qc = useQueryClient();
  const canWrite = useCategoryWriteAccess();
  const key = queryKeys.menuCategories();

  return useMutation({
    mutationFn: (id: string) => api.menuCategories.remove(id),
    onMutate: async (id) => {
      if (!canWrite) return denyMutation();
      await qc.cancelQueries({ queryKey: key });
      const snapshot = qc.getQueryData<MenuCategory[]>(key);
      qc.setQueryData<MenuCategory[]>(key, (old) => (old ?? []).filter((c) => c.id !== id));
      return { snapshot };
    },
    onError: (err, _id, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(key, ctx.snapshot);
      reportCategoryError(err, "Could not delete category");
    }
  });
}
