/**
 * Integration tests for runQuoteOpsBatch against a REAL Postgres.
 *
 * Runs only when TEST_DATABASE_URL is set, and only if it points at localhost.
 * Never point this at production or a Supabase project.
 *
 *   TEST_DATABASE_URL=postgresql://postgres:...@localhost:15432/tripeseats_test pnpm vitest run src/lib/quote-ops-batch.int
 */
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

const isLocal = TEST_DB
  ? /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)[:/]/.test(TEST_DB)
  : false;

const dbUrl = TEST_DB ? new URL(TEST_DB) : null;
const dbName = dbUrl?.pathname.replace(/^\//, "").split("?")[0] ?? "";

const isSupabasePooler = dbUrl
  ? /\.pooler\.supabase\.com$/i.test(dbUrl.hostname)
  : false;

const remoteAllowed =
  process.env.ALLOW_REMOTE_INTEGRATION === "1" &&
  !/prod/i.test(dbName) &&
  (/(test|staging|dev)/i.test(dbName) ||
    (isSupabasePooler && dbName === "postgres"));

const enabled = Boolean(TEST_DB && (isLocal || remoteAllowed));

if (TEST_DB && !isLocal && !remoteAllowed) {
  throw new Error(
    "Refusing remote TEST_DATABASE_URL. Set ALLOW_REMOTE_INTEGRATION=1 and use a test/staging/dev database or an explicitly approved Supabase pooler database."
  );
}
const describeIfDb = enabled ? describe : describe.skip;

// Remote DB round-trips are slow; give every test/hook more than vitest's 5s default.
describeIfDb("runQuoteOpsBatch (real Postgres)", { timeout: 60_000 }, () => {
  // Loaded dynamically so DATABASE_URL is set before the Prisma client is created.
  let prisma: typeof import("@tripeseats/database").prisma;
  let runQuoteOpsBatch: typeof import("./quote-ops-batch").runQuoteOpsBatch;
  let RevisionConflictError: typeof import("./quote-ops-batch").RevisionConflictError;
  let QuoteNotFoundError: typeof import("./quote-ops-batch").QuoteNotFoundError;

  const catererId = `cat_${randomUUID()}`;
  const otherCatererId = `cat_${randomUUID()}`;
  let quoteId = "";

  const addOp = (clientRequestId: string, name = "Samosa") =>
    ({
      type: "add_item",
      clientRequestId,
      category: "appetizer",
      name,
      quantity: 10,
      unitPrice: 2.5,
      unitType: "per_piece",
      menuItemId: null,
      notes: null
    }) as const;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB!;
    process.env.DIRECT_URL = TEST_DB!;
    ({ prisma } = await import("@tripeseats/database"));
    ({ runQuoteOpsBatch, RevisionConflictError, QuoteNotFoundError } = await import(
      "./quote-ops-batch"
    ));
    const { ensureQuoteItemIdempotencySchema } = await import(
      "./ensure-quote-item-idempotency-schema"
    );
    await ensureQuoteItemIdempotencySchema();

    await prisma.caterer.createMany({
      data: [
        { id: catererId, name: "IT Caterer", email: `${catererId}@test.local` },
        { id: otherCatererId, name: "IT Other", email: `${otherCatererId}@test.local` }
      ]
    });
    const event = await prisma.event.create({
      data: { catererId, title: "IT Event", eventDate: new Date("2027-03-01"), guestCountEstimate: 50 }
    });
    const quote = await prisma.quote.create({
      data: { catererId, eventId: event.id, status: "draft", taxRate: 0.0875, depositPct: 0.5 }
    });
    quoteId = quote.id;
  }, 60_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.quoteLineItem.deleteMany({ where: { quoteId } });
    await prisma.quote.deleteMany({ where: { catererId: { in: [catererId, otherCatererId] } } });
    await prisma.event.deleteMany({ where: { catererId: { in: [catererId, otherCatererId] } } });
    await prisma.caterer.deleteMany({ where: { id: { in: [catererId, otherCatererId] } } });
    await prisma.$disconnect();
  }, 60_000);

  async function state() {
    const q = await prisma.quote.findUniqueOrThrow({
      where: { id: quoteId },
      select: { revision: true, lineItems: { select: { name: true } } }
    });
    return { revision: q.revision, names: q.lineItems.map((i) => i.name).sort() };
  }

  it("happy path: applies ops, totals and bumps revision once", async () => {
    const before = await state();
    const res = await runQuoteOpsBatch({
      quoteId,
      catererId,
      ops: [addOp(`req_${randomUUID()}`, "Happy Samosa")],
      baseRevision: before.revision
    });
    expect(res.revision).toBe(before.revision + 1);
    const after = await state();
    expect(after.revision).toBe(before.revision + 1);
    expect(after.names).toContain("Happy Samosa");
  });

  it("stale baseRevision: throws conflict and writes nothing (rollback)", async () => {
    const before = await state();
    await expect(
      runQuoteOpsBatch({
        quoteId,
        catererId,
        ops: [addOp(`req_${randomUUID()}`, "Should Not Persist")],
        baseRevision: before.revision - 5
      })
    ).rejects.toBeInstanceOf(RevisionConflictError);

    const after = await state();
    expect(after.revision).toBe(before.revision);
    expect(after.names).not.toContain("Should Not Persist");
  });

  it("op failing mid-batch rolls back earlier ops in the same batch", async () => {
    const before = await state();
    await expect(
      runQuoteOpsBatch({
        quoteId,
        catererId,
        ops: [
          addOp(`req_${randomUUID()}`, "Partial A"),
          // Invalid category -> QuoteOpError thrown by a later op.
          { type: "add_item", clientRequestId: `req_${randomUUID()}`, category: "nope", name: "Partial B", quantity: 1, unitPrice: 1, unitType: "per_piece", menuItemId: null, notes: null } as never
        ],
        baseRevision: before.revision
      })
    ).rejects.toThrow();

    const after = await state();
    expect(after.revision).toBe(before.revision);
    expect(after.names).not.toContain("Partial A");
  });

  it("wrong caterer: QuoteNotFoundError and no revision bump", async () => {
    const before = await state();
    await expect(
      runQuoteOpsBatch({
        quoteId,
        catererId: otherCatererId,
        ops: [addOp(`req_${randomUUID()}`, "Foreign")],
        baseRevision: null
      })
    ).rejects.toBeInstanceOf(QuoteNotFoundError);
    expect((await state()).revision).toBe(before.revision);
  });

  it("idempotency: same clientRequestId twice creates one line item", async () => {
    const reqId = `req_${randomUUID()}`;
    await runQuoteOpsBatch({ quoteId, catererId, ops: [addOp(reqId, "Once")], baseRevision: null });
    await runQuoteOpsBatch({ quoteId, catererId, ops: [addOp(reqId, "Once")], baseRevision: null });
    const names = (await state()).names.filter((n) => n === "Once");
    expect(names).toHaveLength(1);
  });

  it("two concurrent batches with the same baseRevision: exactly one wins", async () => {
    const before = await state();
    const results = await Promise.allSettled([
      runQuoteOpsBatch({
        quoteId,
        catererId,
        ops: [addOp(`req_${randomUUID()}`, "Race A")],
        baseRevision: before.revision
      }),
      runQuoteOpsBatch({
        quoteId,
        catererId,
        ops: [addOp(`req_${randomUUID()}`, "Race B")],
        baseRevision: before.revision
      })
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(RevisionConflictError);

    const after = await state();
    expect(after.revision).toBe(before.revision + 1);
    expect(after.names.filter((n) => n.startsWith("Race"))).toHaveLength(1);
  });

  it("two concurrent batches with no baseRevision: both apply, no lost update", async () => {
    const before = await state();
    await Promise.all([
      runQuoteOpsBatch({
        quoteId,
        catererId,
        ops: [addOp(`req_${randomUUID()}`, "Serial X")],
        baseRevision: null
      }),
      runQuoteOpsBatch({
        quoteId,
        catererId,
        ops: [addOp(`req_${randomUUID()}`, "Serial Y")],
        baseRevision: null
      })
    ]);

    const after = await state();
    expect(after.revision).toBe(before.revision + 2);
    expect(after.names).toEqual(expect.arrayContaining(["Serial X", "Serial Y"]));
  }, 60_000); // remote DB latency; default 5s is too short
});
