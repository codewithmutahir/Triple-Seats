import type { Prisma } from "@tripeseats/database";
import { prisma } from "@tripeseats/database";

/** Root Prisma client, or the client handed to us inside an interactive transaction. */
export type DbClient = Prisma.TransactionClient | typeof prisma;

function isRootClient(db: DbClient): db is typeof prisma {
  return typeof (db as { $transaction?: unknown }).$transaction === "function";
}

/**
 * Run `fn` in a transaction. If we are already inside one, reuse it
 * (Prisma does not allow nested $transaction calls on a tx client).
 */
export function withTx<T>(
  db: DbClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  if (isRootClient(db)) return db.$transaction(fn);
  return fn(db);
}
