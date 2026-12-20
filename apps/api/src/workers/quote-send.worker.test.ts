import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendQuoteEmail: vi.fn(),
  updateMany: vi.fn(),
  listeners: {} as Record<string, (...args: unknown[]) => unknown>,
  processor: null as null | ((job: unknown) => Promise<void>)
}));

vi.mock("@tripeseats/database", () => ({
  prisma: { quote: { updateMany: mocks.updateMany } }
}));

vi.mock("../lib/quote-send-job", () => ({
  sendQuoteEmail: mocks.sendQuoteEmail
}));

vi.mock("../lib/queue/quote-send-queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/queue/quote-send-queue")>();
  return { ...actual, createRedisConnection: () => ({ disconnect: vi.fn() }) };
});

vi.mock("bullmq", () => ({
  // vitest 4: `new` ke saath vi.fn() ka implementation function keyword se hona chahiye
  Worker: vi.fn().mockImplementation(function (_name: string, processor: never) {
    mocks.processor = processor;
    return {
      on: (event: string, fn: (...args: unknown[]) => unknown) => {
        mocks.listeners[event] = fn;
      },
      close: vi.fn()
    };
  })
}));

import { startQuoteSendWorker } from "./quote-send.worker";
import { QUOTE_SEND_ATTEMPTS } from "../lib/queue/quote-send-queue";

const JOB_DATA = { quoteId: "quote_1", catererId: "cat_1" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  mocks.listeners = {};
  mocks.processor = null;
  mocks.updateMany.mockResolvedValue({ count: 1 });
  startQuoteSendWorker();
});

describe("quote-send worker", () => {
  it("processor sends with job-id based idempotency key (same across retries)", async () => {
    mocks.sendQuoteEmail.mockResolvedValue(undefined);

    await mocks.processor!({ id: "42", data: JOB_DATA });

    expect(mocks.sendQuoteEmail).toHaveBeenCalledWith("quote_1", "cat_1", "quote-send/quote_1/42");
  });

  it("processor rejects malformed job data before touching email", async () => {
    await expect(mocks.processor!({ id: "1", data: { quoteId: "" } })).rejects.toThrow();
    expect(mocks.sendQuoteEmail).not.toHaveBeenCalled();
  });

  it("failed listener does NOT mark send_failed while retries remain", async () => {
    await mocks.listeners.failed(
      { data: JOB_DATA, attemptsMade: 1, opts: { attempts: QUOTE_SEND_ATTEMPTS } },
      new Error("resend 500")
    );

    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("failed listener marks send_failed only on the final attempt, scoped to caterer", async () => {
    await mocks.listeners.failed(
      { data: JOB_DATA, attemptsMade: QUOTE_SEND_ATTEMPTS, opts: { attempts: QUOTE_SEND_ATTEMPTS } },
      new Error("resend 500")
    );

    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "quote_1", catererId: "cat_1" },
      data: { status: "send_failed" }
    });
  });

  it("failed listener survives a DB error without throwing", async () => {
    mocks.updateMany.mockRejectedValue(new Error("db down"));

    await expect(
      mocks.listeners.failed(
        { data: JOB_DATA, attemptsMade: QUOTE_SEND_ATTEMPTS, opts: { attempts: QUOTE_SEND_ATTEMPTS } },
        new Error("resend 500")
      )
    ).resolves.toBeUndefined();
  });
});
