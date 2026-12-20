import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  deleteMany: vi.fn(),
  getAuthorizedSession: vi.fn(),
  writeAuditLog: vi.fn()
}));

vi.mock("@tripeseats/database", () => ({
  prisma: { event: { deleteMany: mocks.deleteMany } }
}));

vi.mock("../lib/authorized-session", () => ({
  getAuthorizedSession: mocks.getAuthorizedSession
}));

vi.mock("../lib/audit-log", () => ({
  AUDIT_ACTIONS: { EVENT_BULK_DELETE: "event.bulk_delete" },
  writeAuditLog: mocks.writeAuditLog
}));

import { eventsRouter } from "./events";

const SESSION = {
  caterer: { id: "cat_1" },
  user: { id: "user_1", email: "owner@example.com" }
};

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: "256kb" }));
  app.use("/api/events", eventsRouter);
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
  mocks.deleteMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => ({
    count: where.id.in.length
  }));
  mocks.writeAuditLog.mockResolvedValue(undefined);
});

async function post(body: unknown, { raw = false } = {}) {
  const res = await fetch(`${baseUrl}/api/events/bulk-delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ? (body as string) : JSON.stringify(body)
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json, text };
}

describe("POST /api/events/bulk-delete — happy path", () => {
  it("deletes the requested events and returns the count", async () => {
    const r = await post({ ids: ["evt_1", "evt_2"] });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ deleted: 2 });
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { catererId: "cat_1", id: { in: ["evt_1", "evt_2"] } }
    });
  });

  it("deletes a single event", async () => {
    const r = await post({ ids: ["evt_only"] });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ deleted: 1 });
  });

  it("writes an audit log entry with actor and counts", async () => {
    await post({ ids: ["evt_1", "evt_2"] });
    expect(mocks.writeAuditLog).toHaveBeenCalledTimes(1);
    expect(mocks.writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        catererId: "cat_1",
        actorId: "user_1",
        actorEmail: "owner@example.com",
        action: "event.bulk_delete",
        entityType: "event",
        metadata: { requested: 2, deleted: 2 }
      })
    );
  });
});

describe("POST /api/events/bulk-delete — input edge cases", () => {
  it("dedupes repeated ids before querying", async () => {
    const r = await post({ ids: ["evt_1", "evt_1", "evt_2", "evt_1"] });
    expect(r.status).toBe(200);
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { catererId: "cat_1", id: { in: ["evt_1", "evt_2"] } }
    });
    expect(mocks.writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: { requested: 2, deleted: 2 } })
    );
  });

  it("trims whitespace around ids", async () => {
    await post({ ids: ["  evt_1 ", "evt_2\n"] });
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { catererId: "cat_1", id: { in: ["evt_1", "evt_2"] } }
    });
  });

  it("accepts exactly 500 ids", async () => {
    const ids = Array.from({ length: 500 }, (_, i) => `evt_${i}`);
    const r = await post({ ids });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ deleted: 500 });
  });

  it("rejects 501 ids without touching the database", async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `evt_${i}`);
    const r = await post({ ids });
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ error: "Invalid input" });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["empty ids array", { ids: [] }],
    ["missing ids key", {}],
    ["ids as a string", { ids: "evt_1" }],
    ["ids as an object", { ids: { 0: "evt_1" } }],
    ["numeric item", { ids: [123] }],
    ["null item", { ids: [null] }],
    ["object item", { ids: [{ id: "evt_1" }] }],
    ["empty string item", { ids: [""] }],
    ["whitespace-only item", { ids: ["   "] }],
    ["item over 64 chars", { ids: ["x".repeat(65)] }]
  ])("rejects %s with 400", async (_label, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ error: "Invalid input" });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    expect(mocks.writeAuditLog).not.toHaveBeenCalled();
  });

  it("rejects a JSON null body with 400 (express parser) without touching the database", async () => {
    // Body is rejected by express.json before our handler; only the status is contractual here.
    const r = await post("null", { raw: true });
    expect(r.status).toBe(400);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON without touching the database", async () => {
    const r = await post("{ids: [", { raw: true });
    expect(r.status).toBe(400);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("ignores a catererId sent in the body and scopes to the session caterer", async () => {
    await post({ ids: ["evt_1"], catererId: "cat_victim" });
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { catererId: "cat_1", id: { in: ["evt_1"] } }
    });
  });
});

describe("POST /api/events/bulk-delete — ownership and missing records", () => {
  it("reports only the rows actually deleted when some ids belong to another caterer or do not exist", async () => {
    // The DB filter (catererId + id in) silently skips foreign/missing ids.
    mocks.deleteMany.mockResolvedValueOnce({ count: 1 });
    const r = await post({ ids: ["mine", "other_caterers", "missing"] });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ deleted: 1 });
    expect(mocks.writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: { requested: 3, deleted: 1 } })
    );
  });

  it("returns 200 with deleted 0 when nothing matches", async () => {
    mocks.deleteMany.mockResolvedValueOnce({ count: 0 });
    const r = await post({ ids: ["nope"] });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ deleted: 0 });
  });
});

describe("POST /api/events/bulk-delete — auth and errors", () => {
  it("returns 403 when the role lacks events:write and does not delete", async () => {
    mocks.getAuthorizedSession.mockRejectedValueOnce(
      Object.assign(new Error("Insufficient permission"), { status: 403 })
    );
    const r = await post({ ids: ["evt_1"] });
    expect(r.status).toBe(403);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("returns 401 when there is no session and does not delete", async () => {
    mocks.getAuthorizedSession.mockRejectedValueOnce(
      Object.assign(new Error("Unauthorized"), { status: 401 })
    );
    const r = await post({ ids: ["evt_1"] });
    expect(r.status).toBe(401);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("returns a generic 500 and does not leak the DB error message", async () => {
    mocks.deleteMany.mockRejectedValueOnce(
      new Error("Foreign key constraint failed on the field: quotes_eventId_fkey (P2003)")
    );
    const r = await post({ ids: ["evt_1"] });
    expect(r.status).toBe(500);
    expect(r.json).toEqual({ error: "Internal server error" });
    expect(r.text).not.toContain("P2003");
    expect(r.text).not.toContain("quotes_eventId_fkey");
    expect(mocks.writeAuditLog).not.toHaveBeenCalled();
  });

  it("still returns success when the audit log write fails after the delete", async () => {
    // The rows are already gone at this point. A 500 here would make the UI roll back
    // a delete that actually happened.
    mocks.writeAuditLog.mockRejectedValueOnce(new Error("audit table down"));
    const r = await post({ ids: ["evt_1"] });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ deleted: 1 });
  });
});
