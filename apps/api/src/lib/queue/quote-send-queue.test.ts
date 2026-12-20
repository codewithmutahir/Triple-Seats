import { beforeEach, describe, expect, it, vi } from "vitest";

const addMock = vi.fn();

// vitest 4: `new` ke saath implementation `function` keyword se hona chahiye
vi.mock("bullmq", () => ({
  Queue: vi.fn().mockImplementation(function () {
    return { add: addMock, close: vi.fn() };
  })
}));

vi.mock("ioredis", () => ({
  Redis: vi.fn().mockImplementation(function () {
    return { disconnect: vi.fn() };
  })
}));

import { enqueueQuoteSend, isQueueEnabled, QUOTE_SEND_ATTEMPTS } from "./quote-send-queue";

describe("quote-send-queue", () => {
  beforeEach(() => {
    addMock.mockReset();
    addMock.mockResolvedValue({ id: "job-1" });
    process.env.REDIS_URL = "redis://localhost:6379";
  });

  it("isQueueEnabled reflects REDIS_URL", () => {
    delete process.env.REDIS_URL;
    expect(isQueueEnabled()).toBe(false);
    process.env.REDIS_URL = "redis://localhost:6379";
    expect(isQueueEnabled()).toBe(true);
  });

  it("enqueues only IDs with retry/backoff options and no fixed jobId", async () => {
    await enqueueQuoteSend({ quoteId: "q1", catererId: "c1" });

    expect(addMock).toHaveBeenCalledTimes(1);
    const [name, data, opts] = addMock.mock.calls[0];
    expect(name).toBe("send");
    expect(data).toEqual({ quoteId: "q1", catererId: "c1" });
    expect(opts.attempts).toBe(QUOTE_SEND_ATTEMPTS);
    expect(opts.backoff).toEqual({ type: "exponential", delay: 5000 });
    expect(opts.removeOnComplete).toBe(true);
    // Fixed jobId hota to completed job resend ko block kar deta
    expect(opts.jobId).toBeUndefined();
  });

  it("rejects invalid payload without touching the queue", async () => {
    await expect(enqueueQuoteSend({ quoteId: "", catererId: "c1" })).rejects.toThrow();
    expect(addMock).not.toHaveBeenCalled();
  });

  it("rejects when Redis add hangs past the timeout", async () => {
    vi.useFakeTimers();
    addMock.mockReturnValue(new Promise(() => {}));

    const pending = enqueueQuoteSend({ quoteId: "q1", catererId: "c1" });
    const assertion = expect(pending).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(5_000);
    await assertion;

    vi.useRealTimers();
  });
});
