import { expect, test } from "@playwright/test";

import { mockState, resetMock, useMockApi } from "./support/mock";

// Mock API only (see support/mock.ts). Never runs against a real database.

const EVENT_TYPE_OPTIONS = [
  { label: "Catering By tray Delivery", value: "delivery" },
  { label: "Catering By tray Pickup", value: "pickup" },
  { label: "Catering per Head", value: "order_by_tray" },
  { label: "Full Service Catering (Food + Setup)", value: "full_service" }
] as const;

function futureDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

test.describe("public lead form: event type options", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await useMockApi(context, baseURL!);
    await resetMock({ role: "owner" });
  });

  test("shows exactly the four event type options", async ({ page }) => {
    await page.goto("/embed/e2e-catering");
    await expect(page.getByLabel("Full name")).toBeVisible({ timeout: 30_000 });

    await page.getByLabel("Full name").fill("Option Guest");
    await page.getByLabel("Contact number").fill("555-010-0199");
    await page.getByLabel("Email").fill("option.guest@e2e.test");
    await page.getByRole("button", { name: "Continue" }).click();

    await page.getByRole("combobox", { name: "Event" }).click();
    const options = page.getByRole("option");
    await expect(options).toHaveCount(EVENT_TYPE_OPTIONS.length);
    for (const opt of EVENT_TYPE_OPTIONS) {
      await expect(page.getByRole("option", { name: opt.label, exact: true })).toBeVisible();
    }
  });

  for (const opt of EVENT_TYPE_OPTIONS) {
    test(`submitting "${opt.label}" posts eventType=${opt.value}`, async ({ page }) => {
      await page.goto("/embed/e2e-catering");
      await expect(page.getByLabel("Full name")).toBeVisible({ timeout: 30_000 });

      await page.getByLabel("Full name").fill("Option Guest");
      await page.getByLabel("Contact number").fill("555-010-0199");
      await page.getByLabel("Email").fill("option.guest@e2e.test");
      await page.getByRole("button", { name: "Continue" }).click();

      await page.getByLabel("Event date").fill(futureDate());
      await page.getByLabel("Start time").fill("18:00");
      await page.getByLabel("Event location").fill("Test Hall");
      await page.getByLabel("Number of guests").fill("40");
      await page.getByRole("combobox", { name: "Event" }).click();
      await page.getByRole("option", { name: opt.label, exact: true }).click();
      await page.getByRole("button", { name: "Continue" }).click();

      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await expect(page.getByRole("button", { name: "Submit another inquiry" })).toBeVisible({
        timeout: 15_000
      });

      const { leadPosts } = await mockState();
      const last = leadPosts[leadPosts.length - 1];
      expect(last).toMatchObject({ eventType: opt.value, numberOfGuests: 40 });
    });
  }
});
