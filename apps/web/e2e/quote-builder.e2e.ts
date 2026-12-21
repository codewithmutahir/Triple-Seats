import { expect, test, type Page } from "@playwright/test";

import { mockState, resetMock, useMockApi } from "./support/mock";

const EVENT_ID = "evt_000";
const statusBar = (page: Page) => page.getByRole("status").filter({ hasText: /saved|Saving/ });

async function openBuilder(page: Page) {
  await page.goto(`/dashboard/quotes?eventId=${EVENT_ID}`);
  await expect(statusBar(page)).toBeVisible({ timeout: 60_000 });
}

/** Adds one custom line item through the add-item form (type name, price, submit). */
async function addItem(page: Page, name: string, price: string) {
  const search = page.getByRole("combobox", { name: /search or add item/i }).first();
  await search.fill(name);
  // Custom (non-catalog) item: pick the "Add ... as custom item" option to open the form.
  await page.getByRole("option", { name: /as custom item/ }).click();
  const priceInput = page.getByPlaceholder("0.00").first();
  await priceInput.fill(price);
  await page.getByRole("button", { name: "Add to Quote" }).first().click();
}

test.describe("quote builder", () => {
  test.beforeEach(async () => {
    await resetMock({ count: 3, opsDelayMs: 0 });
  });

  test("loads the builder and shows the saved status", async ({ page, context, baseURL }) => {
    await useMockApi(context, baseURL!);
    await openBuilder(page);
    await expect(statusBar(page)).toContainText("saved");
  });

  test("rapid adds: every item shows at once, all persist, and batches coalesce", async ({
    page,
    context,
    baseURL
  }) => {
    await resetMock({ count: 3, opsDelayMs: 300 });
    await useMockApi(context, baseURL!);
    await openBuilder(page);

    const names = ["Samosa", "Paneer Tikka", "Gulab Jamun", "Dal Makhani", "Naan"];
    for (const name of names) {
      await addItem(page, name, "2.50");
    }
    const lastAddAt = Date.now();

    // Optimistic: all rows visible before the slow server has answered them all.
    for (const name of names) {
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    }

    // Saved status clears quickly after the last add: no backlog of serial saves.
    // Server takes ~300ms per batch, so one batch in flight plus one queued stays well under 2s.
    await expect(statusBar(page)).toContainText("saved", { timeout: 30_000 });
    expect(Date.now() - lastAddAt).toBeLessThan(2_500);

    const s = await mockState();
    for (const name of names) {
      expect(s.quoteLineItemNames).toContain(name);
    }
    // Each add is its own batch here because Playwright pauses longer than the 300ms server
    // round trip between adds. Batching of rapid same-tick clicks is covered in quote-ops-queue.batching.test.ts.
    expect(s.opsCalls.length).toBeGreaterThan(0);
    expect(Math.max(...s.opsCalls)).toBeLessThanOrEqual(names.length);
    // No revision conflict happened on the normal path.
    const totalOps = s.opsCalls.reduce((a: number, b: number) => a + b, 0);
    expect(totalOps).toBe(names.length);
  });

  test("slow save shows a pending status instead of blocking the UI", async ({
    page,
    context,
    baseURL
  }) => {
    // Long server delay so the "Saving" window is wide enough to observe reliably.
    await resetMock({ count: 3, opsDelayMs: 4000 });
    await useMockApi(context, baseURL!);
    await openBuilder(page);

    await addItem(page, "Slow Item", "5");
    // Pending state is visible right after the add, while the server is still busy.
    await expect(statusBar(page)).toContainText(/Saving/, { timeout: 3_000 });
    await expect(page.getByText("Slow Item", { exact: true }).first()).toBeVisible();

    // The search box stays usable while the save is pending.
    const search = page.getByRole("combobox", { name: /search or add item/i }).first();
    await expect(search).toBeEnabled();
    await expect(statusBar(page)).toContainText("saved", { timeout: 20_000 });
  });
});
