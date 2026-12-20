import { z } from "zod";

export const BULK_DELETE_MAX_IDS = 500;

export const bulkDeleteBodySchema = z.object({
  ids: z
    .array(z.string().trim().min(1).max(64))
    .min(1)
    .max(BULK_DELETE_MAX_IDS)
});

/** Trims are applied by the schema; this dedupes so counts and queries stay exact. */
export function normalizeBulkDeleteIds(ids: string[]): string[] {
  return Array.from(new Set(ids));
}
