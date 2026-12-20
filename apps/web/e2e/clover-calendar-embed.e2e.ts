import { expect, test } from "@playwright/test";

import { mockState, resetMock, useMockApi } from "./support/mock";

// Mock API only (see support/mock.ts). Never runs against a real database.

// Clover lives in the Settings "Payments" tab (not the default tab).
async function openPaymentsTab(page: import("@playwright/test").Page) {
  await page.goto("/dashboard/settings");
  await page.getByRole("tab", { name: "Payments" }).click();
}

test.describe("settings: Clover connect", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await useMockApi(context, baseURL!);
    await resetMock({ role: "owner" });
  });

  test("shows the Connect with Clover action with the OAuth start link", async ({ page }) => {
    await openPaymentsTab(page);

    const connect = page.getByRole("link", { name: "Connect with Clover" });
    await expect(connect).toBeVisible({ timeout: 30_000 });
    await expect(connect).toHaveAttribute("href", "/api/clover/oauth/start");
  });

  test("clicking Connect starts the OAuth flow (request reaches /api/clover/oauth/start)", async ({
    page
  }) => {
    await openPaymentsTab(page);
    const connect = page.getByRole("link", { name: "Connect with Clover" });
    await expect(connect).toBeVisible();

    const oauthRequest = page.waitForRequest(
      (req) => new URL(req.url()).pathname === "/api/clover/oauth/start"
    );
    await connect.click();
    await oauthRequest;
  });
});

test.describe("dashboard: calendar", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await useMockApi(context, baseURL!);
    await resetMock({ role: "owner" });
  });

  test("renders the calendar with the month's booking", async ({ page }) => {
    await page.goto("/dashboard/calendar");

    // Event title comes from /api/calendar/init (SSR bootstrap + client calendar)
    await expect(page.getByText("Wedding - Guest 001").first()).toBeVisible({ timeout: 30_000 });
  });
});

test.describe("public embed: lead form", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await useMockApi(context, baseURL!);
    await resetMock({ role: "owner" });
  });

  test("renders for a valid caterer slug", async ({ page }) => {
    await page.goto("/embed/e2e-catering");
    await expect(page.getByLabel("Full name")).toBeVisible({ timeout: 30_000 });
  });

  test("returns 404 for an unknown caterer slug", async ({ page }) => {
    const res = await page.goto("/embed/no-such-caterer");
    expect(res?.status()).toBe(404);
  });

  test("submitting all steps posts the lead to /api/leads", async ({ page }) => {
    await page.goto("/embed/e2e-catering");
    await expect(page.getByLabel("Full name")).toBeVisible({ timeout: 30_000 });

    // Step 1: contact
    await page.getByLabel("Full name").fill("Embed Guest");
    // Validation needs at least 8 digits
    await page.getByLabel("Contact number").fill("555-010-0199");
    await page.getByLabel("Email").fill("embed.guest@e2e.test");
    await page.getByRole("button", { name: "Continue" }).click();

    // Step 2: event details
    await page.getByLabel("Event date").fill(futureDate());
    await page.getByLabel("Start time").fill("18:00");
    await page.getByLabel("Event location").fill("Test Hall");
    await page.getByLabel("Number of guests").fill("40");
    await page.getByRole("combobox", { name: "Event" }).click();
    await page.getByRole("option").first().click();
    await page.getByRole("button", { name: "Continue" }).click();

    // Step 3: submit
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByRole("button", { name: "Submit another inquiry" })).toBeVisible({
      timeout: 15_000
    });

    const { leadPosts } = await mockState();
    expect(leadPosts).toHaveLength(1);
    expect(leadPosts[0]).toMatchObject({
      catererSlug: "e2e-catering",
      guestName: "Embed Guest",
      email: "embed.guest@e2e.test",
      numberOfGuests: 40
    });
  });
});

function futureDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}
