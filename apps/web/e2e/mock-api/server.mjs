// In-memory stand-in for the Express API, used ONLY by Playwright E2E.
// It never connects to a database. Data lives in this process and is reset via /__test/reset.
// Run: node e2e/mock-api/server.mjs (port from E2E_MOCK_API_PORT, default 4010)
import http from "node:http";

const PORT = Number(process.env.E2E_MOCK_API_PORT ?? 4010);
const CATERER_ID = "e2e_caterer";
const USER = { id: "e2e_user", email: "owner@e2e.test", name: "E2E Owner" };

const state = {
  events: [],
  role: "owner",
  listDelayMs: 0,
  failNext: null, // "bulk-delete" -> next bulk-delete returns 500
  deleteCalls: [] // record of ids sent to bulk-delete (for assertions)
};

const STATUSES = ["lead", "discussion", "booked", "completed", "lost"];

function makeEvent(i, overrides = {}) {
  const status = overrides.status ?? STATUSES[i % STATUSES.length];
  const day = 1 + (i % 27);
  return {
    id: `evt_${String(i).padStart(3, "0")}`,
    eventId: undefined, // filled for bookings in toBookingRow
    leadId: null,
    guestName: `Guest ${String(i).padStart(3, "0")}`,
    guestEmail: `guest${i}@e2e.test`,
    contactNumber: "555-0100",
    eventType: "wedding",
    eventTypeLabel: "Wedding",
    customerType: "b2c",
    eventDate: `2027-03-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    startTime: null,
    endTime: null,
    location: `Venue ${i}`,
    guestCount: 50 + i,
    status,
    quoteTotal: status === "booked" || status === "completed" ? 1000 + i : null,
    quoteId: status === "booked" || status === "completed" ? `q_${i}` : null,
    depositStatus: "pending",
    ...overrides
  };
}

function resetData({ count = 3, statuses } = {}) {
  state.events = Array.from({ length: count }, (_, i) =>
    makeEvent(i, statuses ? { status: statuses[i % statuses.length] } : {})
  );
  state.deleteCalls = [];
  state.failNext = null;
}

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => resolve(raw));
  });
}

function paginate(items, url) {
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") ?? 20)));
  const total = items.length;
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize))
  };
}

function toBookingRow(e) {
  return {
    eventId: e.id,
    guestName: e.guestName,
    guestEmail: e.guestEmail,
    eventType: e.eventType,
    eventTypeLabel: e.eventTypeLabel,
    customerType: e.customerType,
    eventDate: e.eventDate,
    startTime: e.startTime,
    endTime: e.endTime,
    location: e.location,
    guestCount: e.guestCount,
    status: e.status,
    quoteTotal: e.quoteTotal,
    quoteId: e.quoteId,
    depositStatus: e.depositStatus
  };
}

async function handle(req, res) {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const path = url.pathname;
  const method = req.method;

  // ---- test control plane (only used by Playwright) ----
  if (path.startsWith("/__test/")) {
    if (path === "/__test/reset" && method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}");
      resetData(body);
      state.role = body.role ?? "owner";
      state.listDelayMs = body.listDelayMs ?? 0;
      return json(res, 200, { ok: true, count: state.events.length });
    }
    if (path === "/__test/fail-next" && method === "POST") {
      state.failNext = "bulk-delete";
      return json(res, 200, { ok: true });
    }
    if (path === "/__test/state" && method === "GET") {
      return json(res, 200, {
        ids: state.events.map((e) => e.id),
        deleteCalls: state.deleteCalls
      });
    }
    return json(res, 404, { error: "unknown test route" });
  }

  // Simulated slow list loads (for loading-state tests)
  if (method === "GET" && state.listDelayMs && path.startsWith("/api/")) {
    await new Promise((r) => setTimeout(r, state.listDelayMs));
  }

  if (path === "/api/auth/get-session") {
    return json(res, 200, { user: USER, session: { id: "e2e_session" } });
  }

  if (path === "/api/team/me") {
    return json(res, 200, {
      role: state.role,
      isOwner: state.role === "owner",
      isSuperAdmin: false,
      isCalendarOnly: state.role === "calendar_only",
      isTeamMember: state.role !== "owner",
      hasPassword: true,
      catererName: "E2E Caterer"
    });
  }

  if (path === "/api/leads" && method === "GET") {
    return json(res, 200, paginate(state.events, url));
  }

  if (path === "/api/bookings" && method === "GET") {
    const rows = state.events
      .filter((e) => e.status === "booked" || e.status === "completed")
      .map(toBookingRow);
    return json(res, 200, paginate(rows, url));
  }

  if (path === "/api/bookings/stats" && method === "GET") {
    return json(res, 200, {
      confirmedThisMonth: state.events.filter((e) => e.status === "booked").length,
      completedAllTime: state.events.filter((e) => e.status === "completed").length,
      revenueThisMonth: 0
    });
  }

  if (path === "/api/events/stats" && method === "GET") {
    const count = (s) => state.events.filter((e) => e.status === s).length;
    return json(res, 200, {
      total: state.events.length,
      lead: count("lead"),
      discussion: count("discussion"),
      booked: count("booked"),
      completed: count("completed"),
      lost: count("lost")
    });
  }

  if (path === "/api/events/bulk-delete" && method === "POST") {
    const raw = await readBody(req);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(res, 400, { error: "Invalid input" });
    }
    const ids = body?.ids;
    if (
      !Array.isArray(ids) ||
      ids.length < 1 ||
      ids.length > 500 ||
      !ids.every((x) => typeof x === "string" && x.trim().length > 0 && x.trim().length <= 64)
    ) {
      return json(res, 400, { error: "Invalid input" });
    }
    state.deleteCalls.push(ids);
    if (state.failNext === "bulk-delete") {
      state.failNext = null;
      return json(res, 500, { error: "Internal server error" });
    }
    const wanted = new Set(ids.map((x) => x.trim()));
    const before = state.events.length;
    state.events = state.events.filter((e) => !wanted.has(e.id));
    return json(res, 200, { deleted: before - state.events.length });
  }

  // Any other GET the dashboard shell asks for: empty but valid.
  if (path.startsWith("/api/")) {
    return json(res, 200, {});
  }

  return json(res, 404, { error: "Not found" });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error("[mock-api]", err);
    json(res, 500, { error: "Internal server error" });
  });
});

// Keep idle sockets longer than Next's pooled fetch, avoids ECONNRESET races.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(PORT, "127.0.0.1", () => {
  resetData();
  console.log(`[mock-api] listening on http://127.0.0.1:${PORT} (no database)`);
});

export { CATERER_ID };
