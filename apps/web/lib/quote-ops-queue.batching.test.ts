import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { quotes: { applyOps: vi.fn() } }
}));
vi.mock("@/lib/quote-analytics", () => ({
  quoteAnalytics: { opsBatchSaved: vi.fn(), opsBatchFailed: vi.fn() }
}));

import { api } from "@/lib/api";
import { QuoteOpsQueue } from "@/lib/quote-ops-queue";
import type { QuoteOp } from "@/lib/quote-ops-types";

const SERVER_MS = 40;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function addOp(i: number): QuoteOp {
  return {
    type: "add_item",
    clientRequestId: `temp_${i}`,
    category: "food",
    name: `Item ${i}`,
    quantity: 1,
    unitPrice: 10,
    unitType: "per_piece",
    menuItemId: null,
    notes: null
  } as QuoteOp;
}

/** Fake server: bumps revision per batch and records the ops it received. */
function installFakeServer() {
  let revision = 0;
  const batches: QuoteOp[][] = [];
  vi.mocked(api.quotes.applyOps).mockImplementation(async (_quoteId, ops) => {
    batches.push(ops);
    await sleep(SERVER_MS);
    revision += 1;
    return {
      quote: { id: "q1", lineItems: [], totalAmount: 0, taxRate: 0.0875, depositPct: 0.5 },
      revision,
      applied: ops.length,
      guestCount: 10
    } as never;
  });
  return {
    batches,
    getRevision: () => revision
  };
}

describe("QuoteOpsQueue batching", () => {
  beforeEach(() => {
    vi.mocked(api.quotes.applyOps).mockReset();
  });

  it("coalesces clicks in the same tick into one request", async () => {
    const server = installFakeServer();
    const queue = new QuoteOpsQueue("evt-same-tick");
    queue.setRevisionProvider(() => server.getRevision());

    const waits = [0, 1, 2, 3, 4].map((i) => queue.enqueueAndWait("q1", addOp(i)));
    await Promise.all(waits);

    expect(server.batches).toHaveLength(1);
    expect(server.batches[0]).toHaveLength(5);
  });

  it("sends the first click immediately, without waiting for a debounce window", async () => {
    const server = installFakeServer();
    const queue = new QuoteOpsQueue("evt-immediate");
    queue.setRevisionProvider(() => server.getRevision());

    const start = performance.now();
    await queue.enqueueAndWait("q1", addOp(0));
    const elapsed = performance.now() - start;

    // Only server time, no 300ms debounce on top.
    expect(elapsed).toBeLessThan(SERVER_MS + 150);
  });

  it("batches ops queued while a request is in flight into one next request", async () => {
    const server = installFakeServer();
    const queue = new QuoteOpsQueue("evt-inflight");
    queue.setRevisionProvider(() => server.getRevision());

    const first = queue.enqueueAndWait("q1", addOp(0));
    await sleep(5); // first batch is now in flight
    const rest = [1, 2, 3, 4].map((i) => queue.enqueueAndWait("q1", addOp(i)));
    await Promise.all([first, ...rest]);

    expect(server.batches.map((b) => b.length)).toEqual([1, 4]);
  });

  it("keeps op order across batches (add then remove of same item)", async () => {
    const server = installFakeServer();
    const queue = new QuoteOpsQueue("evt-order");
    queue.setRevisionProvider(() => server.getRevision());

    const a = queue.enqueueAndWait("q1", { type: "remove_item", itemId: "item_x" });
    await sleep(5);
    const b = queue.enqueueAndWait("q1", addOp(9));
    await Promise.all([a, b]);

    const flat = server.batches.flat();
    expect(flat.map((op) => op.type)).toEqual(["remove_item", "add_item"]);
  });

  it("sends revision with each batch so the server can detect stale writes", async () => {
    const server = installFakeServer();
    const queue = new QuoteOpsQueue("evt-revision");
    queue.setRevisionProvider(() => server.getRevision());

    await queue.enqueueAndWait("q1", addOp(0));
    await queue.enqueueAndWait("q1", addOp(1));

    const revisions = vi.mocked(api.quotes.applyOps).mock.calls.map((call) => call[2]);
    expect(revisions).toEqual([0, 1]);
  });
});
