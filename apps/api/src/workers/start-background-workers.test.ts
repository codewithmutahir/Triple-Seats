import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isQueueEnabled: vi.fn(),
  close: vi.fn(),
  startQuoteSendWorker: vi.fn()
}));

vi.mock("../lib/queue/quote-send-queue", () => ({
  isQueueEnabled: mocks.isQueueEnabled
}));

vi.mock("./quote-send.worker", () => ({
  startQuoteSendWorker: mocks.startQuoteSendWorker
}));

import { startBackgroundWorkers } from "./start-background-workers";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.startQuoteSendWorker.mockReturnValue({ close: mocks.close });
  mocks.close.mockResolvedValue(undefined);
});

describe("startBackgroundWorkers", () => {
  it("returns null and starts nothing when REDIS_URL is not configured", () => {
    mocks.isQueueEnabled.mockReturnValue(false);

    expect(startBackgroundWorkers()).toBeNull();
    expect(mocks.startQuoteSendWorker).not.toHaveBeenCalled();
  });

  it("starts the quote-send worker when queue is enabled, and close() stops it", async () => {
    mocks.isQueueEnabled.mockReturnValue(true);

    const workers = startBackgroundWorkers();

    expect(mocks.startQuoteSendWorker).toHaveBeenCalledTimes(1);
    expect(workers).not.toBeNull();
    await workers!.close();
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });
});
