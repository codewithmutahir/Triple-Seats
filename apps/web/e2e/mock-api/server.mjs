// In-memory stand-in for the Express API, used ONLY by Playwright E2E.
// It never connects to a database. Data lives in this process and is reset via /__test/reset.
// Run: node e2e/mock-api/server.mjs (port from E2E_MOCK_API_PORT, default 4010)
import http from "node:http";

const PORT = Number(process.env.E2E_MOCK_API_PORT ?? 4010);
const CATERER_ID = "e2e_caterer";
const USER = { id: "e2e_user", email: "owner@e2e.test", name: "E2E Owner" };

/** Same 15 built-ins the API seeds (slug + label + order). */
const MOCK_MENU_CATEGORIES = [
  ["appetizer", "Appetizers"], ["veg_gravy", "Veg Gravy"], ["chicken_gravy", "Chicken Gravy"],
  ["mutton_gravy", "Mutton Gravy"], ["rice_chicken", "Rice & Chicken"], ["rice_mutton", "Rice & Mutton"],
  ["breads", "Breads"], ["side_items", "Side Items"], ["bbq", "BBQ"], ["dessert", "Desserts"],
  ["beverages", "Beverages"], ["equipment", "Equipment"], ["delivery", "Delivery"],
  ["labor", "Labor & Staffing"], ["other", "Other"]
].map(([slug, label], i) => ({ id: `mc_${slug}`, slug, label, isBuiltIn: true, sortOrder: i + 1 }));

function sortedCategories() {
  return [...state.menuCategories].sort((a, b) => a.sortOrder - b.sortOrder);
}

const state = {
  events: [],
  role: "owner",
  menuCategories: MOCK_MENU_CATEGORIES.map((c) => ({ ...c })),
  categoriesInUse: [], // slugs the mock refuses to delete (409), set via /__test/category-in-use
  listDelayMs: 0,
  failNext: null, // "bulk-delete" -> next bulk-delete returns 500
  deleteCalls: [], // record of ids sent to bulk-delete (for assertions)
  leadPosts: [], // bodies POSTed to /api/leads (embed/intake form assertions)
  // Quote builder: one quote per event, keyed by eventId. Mirrors server revision rules.
  quotes: {},
  quoteIdempotency: {}, // `${quoteId}:${clientRequestId}` -> lineItemId
  opsCalls: [], // size of each ops batch received, in order
  opsDelayMs: 0 // simulated server latency for PATCH /ops
};

// Clover settings: not connected, OAuth available (matches SettingsCloverConnection).
const CLOVER_DISCONNECTED = {
  connected: false,
  configured: false,
  source: "none",
  oauthConnected: false,
  oauthAvailable: true,
  merchantId: null,
  publicKey: null,
  hasPrivateKey: false,
  hasWebhookSecret: false,
  privateKeyHint: null,
  webhookSecretHint: null,
  connectedAt: null,
  webhookUrl: "https://e2e.test/api/webhooks/clover",
  successUrl: "https://e2e.test/pay/success"
};

const PUBLIC_CATERER = { name: "E2E Catering", slug: "e2e-catering" };

// One booking-like event in the current month, so the calendar has something to render.
function calendarEvents() {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15, 12, 0, 0));
  return [
    {
      id: "cal_evt_1",
      title: "Wedding - Guest 001",
      start: start.toISOString(),
      status: "booked",
      guestName: "Guest 001",
      location: "Venue 1",
      guestCount: 51,
      color: "#10B981",
      eventTitle: "Wedding",
      hasQuote: true
    }
  ];
}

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
  state.leadPosts = [];
  state.failNext = null;
  state.menuCategories = MOCK_MENU_CATEGORIES.map((c) => ({ ...c }));
  state.categoriesInUse = [];
}

function ensureQuote(eventId) {
  if (!state.quotes[eventId]) {
    state.quotes[eventId] = {
      id: `quote_${eventId}`,
      eventId,
      status: "draft",
      revision: 0,
      taxRate: 0.0875,
      depositPct: 0.5,
      totalAmount: 0,
      notes: null,
      dueDate: null,
      lineItems: []
    };
  }
  return state.quotes[eventId];
}

function findQuoteById(quoteId) {
  return Object.values(state.quotes).find((q) => q.id === quoteId) ?? null;
}

function quoteView(quote) {
  return {
    ...quote,
    lineItems: quote.lineItems.map((i) => ({ ...i }))
  };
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
      state.quotes = {};
      state.quoteIdempotency = {};
      state.opsCalls = [];
      state.opsDelayMs = body.opsDelayMs ?? 0;
      return json(res, 200, { ok: true, count: state.events.length });
    }
    if (path === "/__test/category-in-use" && method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}");
      state.categoriesInUse.push(String(body.slug));
      return json(res, 200, { ok: true });
    }
    if (path === "/__test/fail-next" && method === "POST") {
      state.failNext = "bulk-delete";
      return json(res, 200, { ok: true });
    }
    if (path === "/__test/state" && method === "GET") {
      return json(res, 200, {
        ids: state.events.map((e) => e.id),
        deleteCalls: state.deleteCalls,
        leadPosts: state.leadPosts,
        opsCalls: state.opsCalls,
        quoteLineItemNames: Object.values(state.quotes).flatMap((q) =>
          q.lineItems.map((i) => i.name)
        ),
        quoteRevisions: Object.fromEntries(
          Object.values(state.quotes).map((q) => [q.id, q.revision])
        )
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

  if (path === "/api/leads" && method === "POST") {
    const raw = await readBody(req);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(res, 400, { error: "Invalid input" });
    }
    state.leadPosts.push(body);
    return json(res, 201, { id: `lead_${state.leadPosts.length}`, status: "received" });
  }

  // Settings > Profile (SettingsProfile shape)
  if (path === "/api/caterer" && method === "GET") {
    return json(res, 200, {
      caterer: {
        id: CATERER_ID,
        name: "E2E Caterer",
        email: USER.email,
        phone: "555-010-0100",
        timezone: "America/New_York",
        currencyCode: "USD",
        websiteUrl: null,
        slug: PUBLIC_CATERER.slug
      }
    });
  }

  if (path === "/api/caterer/clover" && method === "GET") {
    return json(res, 200, { clover: CLOVER_DISCONNECTED });
  }

  if (path === "/api/calendar/init" && method === "GET") {
    return json(res, 200, { events: calendarEvents() });
  }

  const catererMatch = path.match(/^\/api\/caterers\/([^/]+)$/);
  if (catererMatch && method === "GET") {
    if (catererMatch[1] !== PUBLIC_CATERER.slug) return json(res, 404, { error: "Not found" });
    return json(res, 200, { caterer: PUBLIC_CATERER });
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
  // Feature flags. Real API advertises all three; the mock only implements quoteBuilder,
  // so the other two stay off and the dashboard uses its legacy per-endpoint path.
  if (path === "/api/meta" && method === "GET") {
    return json(res, 200, { features: { dashboardAll: false, calendarInit: false, quoteBuilder: true } });
  }

  // ---- Menu categories (mirrors apps/api routes/menu-categories.ts) ----
  if (path === "/api/menu-categories" && method === "GET") {
    return json(res, 200, { categories: sortedCategories() });
  }
  if (path === "/api/menu-categories" && method === "POST") {
    const body = JSON.parse((await readBody(req)) || "{}");
    const label = String(body.label ?? "").trim();
    if (!label) return json(res, 400, { error: "Category name is required" });
    const slug = label.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (!slug) return json(res, 400, { error: "Category name needs at least one letter or number." });
    if (state.menuCategories.some((c) => c.slug === slug)) {
      return json(res, 409, { error: "A category with this name already exists." });
    }
    const sortOrder = Math.max(0, ...state.menuCategories.map((c) => c.sortOrder)) + 1;
    const category = { id: `mc_${slug}`, slug, label, isBuiltIn: false, sortOrder };
    state.menuCategories.push(category);
    return json(res, 201, { category });
  }
  const categoryMatch = path.match(/^\/api\/menu-categories\/([^/]+)$/);
  if (categoryMatch && method === "PATCH") {
    const id = decodeURIComponent(categoryMatch[1]);
    const body = JSON.parse((await readBody(req)) || "{}");
    const label = String(body.label ?? "").trim();
    const category = state.menuCategories.find((c) => c.id === id);
    if (!category) return json(res, 404, { error: "Category not found." });
    if (!label) return json(res, 400, { error: "Category name is required" });
    category.label = label; // slug stays: items reference it
    return json(res, 200, { category });
  }
  if (categoryMatch && method === "DELETE") {
    const id = decodeURIComponent(categoryMatch[1]);
    const category = state.menuCategories.find((c) => c.id === id);
    if (!category) return json(res, 404, { error: "Category not found." });
    if (state.categoriesInUse.includes(category.slug)) {
      return json(res, 409, {
        error: "This category is in use by menu items or quotes. Move or remove those first.",
        code: "CATEGORY_IN_USE"
      });
    }
    state.menuCategories = state.menuCategories.filter((c) => c.id !== id);
    return json(res, 200, { ok: true });
  }
  // Settings menu list: no items in the mock, so every category is empty.
  if (path === "/api/menu-items/all" && method === "GET") {
    return json(res, 200, {});
  }

  // ---- Quote builder (mirrors apps/api quote revision + idempotency rules) ----
  const quoteMatch = path.match(/^\/api\/quotes\/builder\/([^/]+)$/);
  if (quoteMatch && method === "GET") {
    const eventId = decodeURIComponent(quoteMatch[1]);
    const quote = ensureQuote(eventId);
    return json(res, 200, {
      quote: quoteView(quote),
      packages: [],
      menuItemsByCategory: {},
      menuCategories: sortedCategories(),
      menuPreferences: [],
      event: { id: eventId, customerType: "b2c", status: "lead", title: "E2E Event", guestCountEstimate: 50 }
    });
  }

  const opsMatch = path.match(/^\/api\/quotes\/([^/]+)\/ops$/);
  if (opsMatch && method === "PATCH") {
    const quote = findQuoteById(decodeURIComponent(opsMatch[1]));
    if (!quote) return json(res, 404, { error: "Quote not found." });

    const body = JSON.parse((await readBody(req)) || "{}");
    const ops = Array.isArray(body.ops) ? body.ops : [];
    state.opsCalls.push(ops.length);
    if (state.opsDelayMs > 0) await new Promise((r) => setTimeout(r, state.opsDelayMs));

    if (typeof body.baseRevision === "number" && body.baseRevision !== quote.revision) {
      return json(res, 409, {
        error: "Quote was updated elsewhere. Reloading latest version.",
        code: "REVISION_CONFLICT",
        revision: quote.revision
      });
    }

    for (const op of ops) {
      if (op.type === "add_item") {
        const key = `${quote.id}:${op.clientRequestId}`;
        if (state.quoteIdempotency[key]) continue;
        const id = `item_${quote.lineItems.length + 1}_${Math.random().toString(36).slice(2, 7)}`;
        quote.lineItems.push({
          id,
          quoteId: quote.id,
          category: op.category,
          name: op.name,
          quantity: op.quantity ?? 1,
          unitPrice: op.unitPrice ?? 0,
          unitType: op.unitType,
          menuItemId: null,
          packageId: null,
          appliedTier: null,
          appliedTierLabel: null,
          notes: op.notes ?? null
        });
        state.quoteIdempotency[key] = id;
      } else if (op.type === "remove_item") {
        quote.lineItems = quote.lineItems.filter((i) => i.id !== op.itemId);
      }
    }

    quote.totalAmount = quote.lineItems.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
    quote.revision += 1;
    return json(res, 200, {
      quote: quoteView(quote),
      applied: ops.length,
      revision: quote.revision,
      guestCount: 50
    });
  }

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
