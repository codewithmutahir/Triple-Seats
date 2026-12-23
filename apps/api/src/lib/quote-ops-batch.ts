import { prisma } from "@tripeseats/database";

import { applyQuoteOps, type QuoteOp } from "./quote-ops";
import { persistQuoteTotals } from "./persist-quote-totals";

/** Thrown when the client's baseRevision is stale. Rolls back the whole batch. */
export class RevisionConflictError extends Error {
  constructor(readonly serverRevision: number) {
    super("Quote was updated elsewhere. Reloading latest version.");
  }
}

export class QuoteNotFoundError extends Error {}

export type QuoteOpsBatchOptions = {
  quoteId: string;
  catererId: string;
  ops: QuoteOp[];
  baseRevision: number | null;
  timeoutMs?: number;
  maxWaitMs?: number;
  /** Optional hook for timing each step (perf timer). */
  onStep?: (step: string) => void;
};

/**
 * Apply one batch of quote ops atomically.
 *
 * 1. Row lock: UPDATE bumps revision, so a concurrent batch for the same quote waits here.
 * 2. Revision check: stale baseRevision → RevisionConflictError → rollback.
 * 3. Ops + totals run inside the same transaction.
 *
 * Any throw inside rolls back every write, including the revision bump.
 */
export async function runQuoteOpsBatch(opts: QuoteOpsBatchOptions) {
  const { quoteId, catererId, ops, baseRevision, onStep } = opts;

  return prisma.$transaction(
    async (tx) => {
      const locked = await tx.quote.updateMany({
        where: { id: quoteId, catererId },
        data: { revision: { increment: 1 } }
      });
      if (locked.count === 0) throw new QuoteNotFoundError();
      onStep?.("tx:lock");

      const current = await tx.quote.findUniqueOrThrow({
        where: { id: quoteId },
        select: { revision: true }
      });
      const previousRevision = current.revision - 1;

      if (baseRevision !== null && baseRevision !== previousRevision) {
        throw new RevisionConflictError(previousRevision);
      }

      await applyQuoteOps(quoteId, catererId, ops, tx);
      onStep?.("tx:ops");

      const updated = await persistQuoteTotals(quoteId, tx);
      if (!updated) throw new QuoteNotFoundError();
      onStep?.("tx:totals");

      return { updated, revision: current.revision };
    },
    {
      timeout: opts.timeoutMs ?? 30_000,
      maxWait: opts.maxWaitMs ?? 15_000
    }
  );
}
