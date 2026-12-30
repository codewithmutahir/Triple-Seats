import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  updateMany: vi.fn(),
  getAuthorizedSession: vi.fn(),
  loadQuoteForCaterer: vi.fn(),
  persistQuoteTotals: vi.fn(),
  getResend: vi.fn(),
  isQueueEnabled: vi.fn(),
  enqueueQuoteSend: vi.fn(),
  sendQuoteEmailInline: vi.fn()
}));

vi.mock("@tripeseats/database", () => ({
  prisma: { quote: { updateMany: mocks.updateMany } }
}));

vi.mock("../lib/authorized-session", () => ({
  getAuthorizedSession: mocks.getAuthorizedSession
}));

vi.mock("../lib/quote-package-mutations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/quote-package-mutations")>();
  return { ...actual, loadQuoteForCaterer: mocks.loadQuoteForCaterer };
});

vi.mock("../lib/persist-quote-totals", () => ({
  persistQuoteTotals: mocks.persistQuoteTotals
}));

vi.mock("../lib/mail", () => ({
  getResend: mocks.getResend,
  resendFromEmail: () => "test@example.com",
  resendFromEmailFor: () => "test@example.com",
  escapeHtml: (s: string) => s
}));

vi.mock("../lib/queue/quote-send-queue", () => ({
  isQueueEnabled: mocks.isQueueEnabled,
  enqueueQuoteSend: mocks.enqueueQuoteSend
}));

vi.mock("../lib/quote-send-job", () => ({
  sendQuoteEmailInline: mocks.sendQuoteEmailInline
}));

import { quotesRouter } from "./quotes";

const CATERER_ID = "cat_1";
const QUOTE_ID = "quote_1";
const SESSION = {
  caterer: { id: CATERER_ID },
  user: { id: "user_1", email: "owner@example.com" }
};

function quoteFixture(overrides: { status?: string; email?: string | null } = {}) {
  const email = overrides.email === undefined ? "guest@example.com" : overrides.email;
  return {
    id: QUOTE_ID,
    status: overrides.status ?? "draft",
    event: { primaryGuest: email === null ? null : { email } }
  };
}

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: "256kb" }));
  app.use("/api/quotes", quotesRouter);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.getAuthorizedSession.mockResolvedValue(SESSION);
  mocks.loadQuoteForCaterer.mockResolvedValue(quoteFixture());
  mocks.persistQuoteTotals.mockResolvedValue(undefined);
  mocks.getResend.mockReturnValue({});
  mocks.isQueueEnabled.mockReturnValue(true);
  mocks.enqueueQuoteSend.mockResolvedValue(undefined);
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

async function postSend() {
  const res = await fetch(`${baseUrl}/api/quotes/${QUOTE_ID}/send`, { method: "POST" });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

describe("POST /api/quotes/:id/send", () => {
  it("claims status atomically, enqueues one job with IDs only, returns 202", async () => {
    const { status, body } = await postSend();

    expect(status).toBe(202);
    expect(body).toEqual({ status: "processing", quoteId: QUOTE_ID });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: QUOTE_ID, catererId: CATERER_ID, status: { not: "sending" } },
      data: { status: "sending" }
    });
    expect(mocks.enqueueQuoteSend).toHaveBeenCalledTimes(1);
    expect(mocks.enqueueQuoteSend).toHaveBeenCalledWith({ quoteId: QUOTE_ID, catererId: CATERER_ID });
    expect(mocks.sendQuoteEmailInline).not.toHaveBeenCalled();
  });

  it("double-click: when claim count is 0, returns 202 and does NOT enqueue again", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });

    const { status, body } = await postSend();

    expect(status).toBe(202);
    expect(body).toEqual({ status: "processing", quoteId: QUOTE_ID });
    expect(mocks.enqueueQuoteSend).not.toHaveBeenCalled();
  });

  it("already sending: CAS finds no row to claim (count 0), returns 202, no enqueue", async () => {
    mocks.loadQuoteForCaterer.mockResolvedValue(quoteFixture({ status: "sending" }));
    mocks.updateMany.mockResolvedValue({ count: 0 });

    const { status, body } = await postSend();

    expect(status).toBe(202);
    expect(body).toEqual({ status: "processing", quoteId: QUOTE_ID });
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: { not: "sending" } }) })
    );
    expect(mocks.enqueueQuoteSend).not.toHaveBeenCalled();
  });

  it("enqueue failure: reverts status to previous value and returns 503", async () => {
    mocks.loadQuoteForCaterer.mockResolvedValue(quoteFixture({ status: "draft" }));
    mocks.enqueueQuoteSend.mockRejectedValue(new Error("Queue enqueue timed out."));

    const { status, body } = await postSend();

    expect(status).toBe(503);
    expect(body.error).toMatch(/could not queue/i);
    expect(mocks.updateMany).toHaveBeenLastCalledWith({
      where: { id: QUOTE_ID, catererId: CATERER_ID },
      data: { status: "draft" }
    });
    // Internal error message client ko nahi jana chahiye
    expect(JSON.stringify(body)).not.toMatch(/timed out/);
  });

  it("dev fallback: when REDIS_URL is unset, runs inline and never enqueues", async () => {
    mocks.isQueueEnabled.mockReturnValue(false);

    const { status } = await postSend();

    expect(status).toBe(202);
    expect(mocks.enqueueQuoteSend).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(mocks.sendQuoteEmailInline).toHaveBeenCalledWith(QUOTE_ID, CATERER_ID)
    );
  });

  it("returns 400 and does not claim when guest email is missing", async () => {
    mocks.loadQuoteForCaterer.mockResolvedValue(quoteFixture({ email: null }));

    const { status, body } = await postSend();

    expect(status).toBe(400);
    expect(body.error).toMatch(/guest email/i);
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.enqueueQuoteSend).not.toHaveBeenCalled();
  });

  it("returns 503 and does not claim when email service is not configured", async () => {
    mocks.getResend.mockReturnValue(null);

    const { status } = await postSend();

    expect(status).toBe(503);
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.enqueueQuoteSend).not.toHaveBeenCalled();
  });

  it("returns 404 when quote does not belong to caterer", async () => {
    mocks.loadQuoteForCaterer.mockResolvedValue(null);

    const { status } = await postSend();

    expect(status).toBe(404);
    expect(mocks.enqueueQuoteSend).not.toHaveBeenCalled();
  });
});
