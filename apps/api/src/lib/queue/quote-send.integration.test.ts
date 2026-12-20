/**
 * Real Redis integration test. Runs only when REDIS_TEST_URL is set, e.g.:
 *   REDIS_TEST_URL=redis://localhost:6379 pnpm --filter api test
 * Mocks only email/DB side effects; BullMQ queue + worker are real.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendQuoteEmail: vi.fn(),
  updateMany: vi.fn()
}));

vi.mock("@tripeseats/database", () => ({
  prisma: { quote: { updateMany: mocks.updateMany } }
}));

vi.mock("../quote-send-job", () => ({
  sendQuoteEmail: mocks.sendQuoteEmail
}));

const REDIS_TEST_URL = process.env.REDIS_TEST_URL?.trim();

describe.skipIf(!REDIS_TEST_URL)("quote-send queue (real Redis)", () => {
  let workerClose: (() => Promise<void>) | undefined;
  let closeQueues: (() => Promise<void>) | undefined;
  let enqueueQuoteSend: ((d: { quoteId: string; catererId: string }) => Promise<void>) | undefined;

  beforeAll(async () => {
    process.env.REDIS_URL = REDIS_TEST_URL;
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    const queue = await import("./quote-send-queue");
    const { startQuoteSendWorker } = await import("../../workers/quote-send.worker");
    enqueueQuoteSend = queue.enqueueQuoteSend;
    closeQueues = queue.closeQueues;

    const worker = startQuoteSendWorker();
    workerClose = () => worker.close();
    await worker.waitUntilReady();
  });

  afterAll(async () => {
    await workerClose?.();
    await closeQueues?.();
  });

  it("processes an enqueued job end-to-end through the worker", async () => {
    mocks.sendQuoteEmail.mockResolvedValue(undefined);

    await enqueueQuoteSend!({ quoteId: "it_quote_ok", catererId: "it_cat" });

    await vi.waitFor(
      () =>
        expect(mocks.sendQuoteEmail).toHaveBeenCalledWith(
          "it_quote_ok",
          "it_cat",
          expect.stringMatching(/^quote-send\/it_quote_ok\//)
        ),
      { timeout: 15_000, interval: 200 }
    );
    expect(mocks.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "send_failed" } })
    );
  }, 20_000);
});
