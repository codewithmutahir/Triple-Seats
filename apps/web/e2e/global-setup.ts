import type { FullConfig } from "@playwright/test";

/**
 * Next dev compiles each route on first hit, which can take longer than a test timeout.
 * Warm the routes once before any spec runs so the specs measure the UI, not compilation.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL ?? "http://localhost:3100";
  const cookie = "better-auth.session_token=e2e-session-token";
  const routes = ["/login", "/dashboard/leads", "/dashboard/bookings", "/dashboard/events"];

  for (const route of routes) {
    const started = Date.now();
    const res = await fetch(`${baseURL}${route}`, {
      headers: { cookie },
      redirect: "manual",
      signal: AbortSignal.timeout(180_000)
    });
    await res.text();
    console.log(`[e2e warm-up] ${route} -> ${res.status} in ${Date.now() - started}ms`);
  }
}
