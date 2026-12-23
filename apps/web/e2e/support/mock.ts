import type { BrowserContext } from "@playwright/test";

/** Mock API only. Never point this at a real database or the production API. */
export const MOCK_API = `http://127.0.0.1:${process.env.E2E_MOCK_API_PORT ?? 4010}`;

export type ResetOptions = {
  count?: number;
  statuses?: string[];
  role?: "owner" | "admin" | "manager" | "sales" | "ops" | "viewer" | "calendar_only";
  listDelayMs?: number;
  opsDelayMs?: number;
};

export async function resetMock(opts: ResetOptions = {}): Promise<void> {
  const res = await fetch(`${MOCK_API}/__test/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(opts)
  });
  if (!res.ok) throw new Error(`mock reset failed: ${res.status}`);
}

export async function failNextBulkDelete(): Promise<void> {
  const res = await fetch(`${MOCK_API}/__test/fail-next`, { method: "POST" });
  if (!res.ok) throw new Error(`mock fail-next failed: ${res.status}`);
}

export type MockState = {
  ids: string[];
  deleteCalls: string[][];
  leadPosts: Record<string, unknown>[];
  opsCalls: number[];
  quoteLineItemNames: string[];
};

export async function mockState(): Promise<MockState> {
  const res = await fetch(`${MOCK_API}/__test/state`);
  return (await res.json()) as MockState;
}

/**
 * Logs the browser in with a fake session cookie and sends every browser `/api/*`
 * request to the mock API. Server-side fetches go to the mock via INTERNAL_API_URL.
 */
export async function useMockApi(context: BrowserContext, baseURL: string): Promise<void> {
  const origin = new URL(baseURL);
  await context.addCookies([
    {
      name: "better-auth.session_token",
      value: "e2e-session-token",
      domain: origin.hostname,
      path: "/"
    }
  ]);

  await context.route(/\/api\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const headers = { ...req.headers() };
    delete headers["host"];
    const response = await route.fetch({
      url: `${MOCK_API}${url.pathname}${url.search}`,
      method: req.method(),
      headers,
      postData: req.postDataBuffer() ?? undefined
    });
    await route.fulfill({ response });
  });
}

/** Make the mock refuse to delete this category (API returns 409 "in use"). */
export async function markCategoryInUse(slug: string): Promise<void> {
  const res = await fetch(`${MOCK_API}/__test/category-in-use`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug })
  });
  if (!res.ok) throw new Error(`mock category-in-use failed: ${res.status}`);
}
