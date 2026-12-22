import { expect, test, type Locator, type Page } from "@playwright/test";

import { failNextBulkDelete, mockState, resetMock, useMockApi } from "./support/mock";

// ---------- helpers ----------

const bar = (page: Page) => page.getByRole("region", { name: "Bulk actions" });

const rowCheckbox = (page: Page, guestName: string) =>
  page.getByRole("checkbox", { name: `Select ${guestName}`, exact: true });

const headerCheckbox = (page: Page, label: string) =>
  page.getByRole("checkbox", { name: `Select all ${label}`, exact: true });

async function openDeleteDialog(page: Page) {
  await bar(page).getByRole("button", { name: "Delete selected" }).click();
  return page.getByRole("alertdialog");
}

async function confirmDelete(page: Page) {
  const dialog = await openDeleteDialog(page);
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
}

/** Click delete and wait for the bulk-delete request to finish, so a later navigation cannot cancel it. */
async function confirmDeleteAndWait(page: Page, path: string) {
  const response = page.waitForResponse(
    (r) => r.url().includes(path) && r.request().method() === "POST"
  );
  await confirmDelete(page);
  return response;
}

async function waitForRows(page: Page, names: string[]) {
  for (const name of names) {
    await expect(page.getByRole("row", { name: new RegExp(name) }).first()).toBeVisible();
  }
}

function rowFor(page: Page, guestName: string): Locator {
  return page.getByRole("row", { name: new RegExp(guestName) }).first();
}

// ---------- LEADS ----------

test.describe("leads: bulk delete", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await useMockApi(context, baseURL!);
    await resetMock({ count: 3, statuses: ["lead"] });
  });

  test("shows checkbox column and rows for the owner", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000", "Guest 001", "Guest 002"]);
    await expect(headerCheckbox(page, "leads")).toBeVisible();
    await expect(rowCheckbox(page, "Guest 000")).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
  });

  test("selecting rows shows the count and deletes only those rows", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000", "Guest 001", "Guest 002"]);

    await rowCheckbox(page, "Guest 000").click();
    await rowCheckbox(page, "Guest 001").click();
    await expect(bar(page)).toContainText("2 leads selected");

    await confirmDelete(page);

    await expect(page.getByText("2 records deleted")).toBeVisible();
    await expect(rowFor(page, "Guest 000")).toHaveCount(0);
    await expect(rowFor(page, "Guest 001")).toHaveCount(0);
    await expect(rowFor(page, "Guest 002")).toBeVisible();
    await expect(bar(page)).toHaveCount(0);

    const state = await mockState();
    expect(state.ids).toEqual(["evt_002"]);
    expect(state.deleteCalls).toEqual([["evt_000", "evt_001"]]);
  });

  test("header checkbox selects every matching row across all pages in one request", async ({ page }) => {
    await resetMock({ count: 25, statuses: ["lead"] });
    await page.goto("/dashboard/leads");
    await expect(rowFor(page, "Guest 000")).toBeVisible();

    await headerCheckbox(page, "leads").click();
    await expect(bar(page)).toContainText("25 leads selected");
    await expect(headerCheckbox(page, "leads")).toHaveAttribute("aria-checked", "true");

    await confirmDelete(page);
    await expect(page.getByText("25 records deleted")).toBeVisible();
    await expect(page.getByText("No leads", { exact: false }).first()).toBeVisible();

    const state = await mockState();
    expect(state.ids).toEqual([]);
    expect(state.deleteCalls).toHaveLength(1);
    expect(state.deleteCalls[0]).toHaveLength(25);
  });

  test("partial selection puts the header checkbox in the mixed state", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000"]);
    await rowCheckbox(page, "Guest 000").click();
    await expect(headerCheckbox(page, "leads")).toHaveAttribute("aria-checked", "mixed");
  });

  test("header checkbox toggled twice clears the selection", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000"]);
    await headerCheckbox(page, "leads").click();
    await expect(bar(page)).toContainText("3 leads selected");
    await headerCheckbox(page, "leads").click();
    await expect(bar(page)).toHaveCount(0);
  });

  test("Clear empties the selection without calling the API", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000"]);
    await rowCheckbox(page, "Guest 000").click();
    await bar(page).getByRole("button", { name: "Clear" }).click();
    await expect(bar(page)).toHaveCount(0);
    await expect(rowCheckbox(page, "Guest 000")).toHaveAttribute("aria-checked", "false");
    expect((await mockState()).deleteCalls).toEqual([]);
  });

  test("cancelling the confirm dialog deletes nothing", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000"]);
    await rowCheckbox(page, "Guest 000").click();

    const dialog = await openDeleteDialog(page);
    await expect(dialog).toContainText("Delete 1 lead?");
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await expect(dialog).toHaveCount(0);
    await expect(rowFor(page, "Guest 000")).toBeVisible();
    await expect(bar(page)).toContainText("1 lead selected");
    expect((await mockState()).deleteCalls).toEqual([]);
  });

  test("confirm dialog warns about cascading quotes and payments", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000"]);
    await rowCheckbox(page, "Guest 000").click();
    const dialog = await openDeleteDialog(page);
    await expect(dialog).toContainText("cannot be undone");
    await expect(dialog).toContainText("Quotes, payments and menu preferences");
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  test("server failure rolls the rows back and shows an error", async ({ page }) => {
    await failNextBulkDelete();
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000", "Guest 001"]);

    await rowCheckbox(page, "Guest 000").click();
    await confirmDelete(page);

    await expect(page.getByText(/Delete failed\. Changes reverted/)).toBeVisible();
    await expect(rowFor(page, "Guest 000")).toBeVisible();
    await expect(rowFor(page, "Guest 001")).toBeVisible();
    expect((await mockState()).ids).toHaveLength(3);
  });

  test("selection is cleared when the search filter changes", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000", "Guest 001"]);
    await rowCheckbox(page, "Guest 000").click();
    await expect(bar(page)).toContainText("1 lead selected");

    await page.getByPlaceholder("Guest name or email").fill("Guest 001");
    await expect(rowFor(page, "Guest 000")).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
  });

  test("deleted rows stay gone after a reload (persisted server-side)", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000"]);
    await rowCheckbox(page, "Guest 000").click();
    await confirmDelete(page);
    await expect(page.getByText("1 record deleted")).toBeVisible();

    await page.reload();
    await expect(rowFor(page, "Guest 001")).toBeVisible();
    await expect(rowFor(page, "Guest 000")).toHaveCount(0);
  });

  test("keyboard: Space toggles a row checkbox", async ({ page }) => {
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000"]);
    await rowCheckbox(page, "Guest 000").focus();
    await page.keyboard.press("Space");
    await expect(bar(page)).toContainText("1 lead selected");
    await page.keyboard.press("Space");
    await expect(bar(page)).toHaveCount(0);
  });

  test("loading: rows and checkboxes appear only after the list loads", async ({ context, baseURL, page }) => {
    await resetMock({ count: 2, statuses: ["lead"], listDelayMs: 1500 });
    await useMockApi(context, baseURL!);
    await page.goto("/dashboard/leads");
    await expect(rowCheckbox(page, "Guest 000")).toHaveCount(0);
    await expect(rowCheckbox(page, "Guest 000")).toBeVisible({ timeout: 15_000 });
  });

  test("empty list: header checkbox is disabled and no bar appears", async ({ page }) => {
    await resetMock({ count: 0, statuses: ["lead"] });
    await page.goto("/dashboard/leads");
    await expect(page.getByRole("row", { name: /Guest/ })).toHaveCount(0);
    await expect(headerCheckbox(page, "leads")).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
  });

  test("viewer role: no selection UI and no way to delete", async ({ context, baseURL, page }) => {
    await resetMock({ count: 2, statuses: ["lead"], role: "viewer" });
    await useMockApi(context, baseURL!);
    await page.goto("/dashboard/leads");
    await waitForRows(page, ["Guest 000"]);
    await expect(headerCheckbox(page, "leads")).toHaveCount(0);
    await expect(rowCheckbox(page, "Guest 000")).toHaveCount(0);
  });
});

// ---------- BOOKINGS ----------

test.describe("bookings: bulk delete", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await useMockApi(context, baseURL!);
    await resetMock({ count: 3, statuses: ["booked", "completed"] });
  });

  test("selecting bookings and deleting removes them (uses eventId rows)", async ({ page }) => {
    await page.goto("/dashboard/bookings");
    await waitForRows(page, ["Guest 000", "Guest 001", "Guest 002"]);

    await rowCheckbox(page, "Guest 001").click();
    await expect(bar(page)).toContainText("1 booking selected");
    await confirmDelete(page);

    await expect(page.getByText("1 record deleted")).toBeVisible();
    await expect(rowFor(page, "Guest 001")).toHaveCount(0);
    await expect(rowFor(page, "Guest 000")).toBeVisible();

    const state = await mockState();
    expect(state.deleteCalls).toEqual([["evt_001"]]);
  });

  test("select all bookings then delete", async ({ page }) => {
    await page.goto("/dashboard/bookings");
    await waitForRows(page, ["Guest 000"]);
    await headerCheckbox(page, "bookings").click();
    await expect(bar(page)).toContainText("3 bookings selected");
    await confirmDelete(page);
    await expect(page.getByText("3 records deleted")).toBeVisible();
    expect((await mockState()).ids).toEqual([]);
  });

  test("failure on bookings rolls back", async ({ page }) => {
    await failNextBulkDelete();
    await page.goto("/dashboard/bookings");
    await waitForRows(page, ["Guest 000"]);
    await headerCheckbox(page, "bookings").click();
    await confirmDelete(page);
    await expect(page.getByText(/Delete failed\. Changes reverted/)).toBeVisible();
    await expect(rowFor(page, "Guest 000")).toBeVisible();
    expect((await mockState()).ids).toHaveLength(3);
  });
});

// ---------- EVENTS ----------

test.describe("events: bulk delete", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await useMockApi(context, baseURL!);
    await resetMock({ count: 3, statuses: ["lead", "booked", "completed"] });
  });

  test("selects and deletes events across statuses", async ({ page }) => {
    await page.goto("/dashboard/events");
    await waitForRows(page, ["Guest 000", "Guest 001", "Guest 002"]);

    await headerCheckbox(page, "events").click();
    await expect(bar(page)).toContainText("3 events selected");
    await await confirmDeleteAndWait(page, "/api/events/bulk-delete");

    await expect(page.getByText("3 records deleted")).toBeVisible();
    await expect(rowFor(page, "Guest 000")).toHaveCount(0);
    expect((await mockState()).ids).toEqual([]);
  });

  test("deleting a booked event is reflected on the bookings page after reload", async ({ page }) => {
    // Seed: Guest 000 = lead, Guest 001 = booked, Guest 002 = completed.
    await page.goto("/dashboard/events");
    await waitForRows(page, ["Guest 001", "Guest 002"]);
    await rowCheckbox(page, "Guest 001").click();
    await await confirmDeleteAndWait(page, "/api/events/bulk-delete");
    await expect(page.getByText("1 record deleted")).toBeVisible();

    await page.goto("/dashboard/bookings");
    await waitForRows(page, ["Guest 002"]);
    await expect(rowFor(page, "Guest 001")).toHaveCount(0);
    await expect(rowFor(page, "Guest 000")).toHaveCount(0); // lead, never a booking
  });

  test("events list failure rolls back and keeps selection-free state", async ({ page }) => {
    await failNextBulkDelete();
    await page.goto("/dashboard/events");
    await waitForRows(page, ["Guest 000"]);
    await headerCheckbox(page, "events").click();
    await await confirmDeleteAndWait(page, "/api/events/bulk-delete");
    await expect(page.getByText(/Delete failed\. Changes reverted/)).toBeVisible();
    await expect(rowFor(page, "Guest 000")).toBeVisible();
    expect((await mockState()).ids).toHaveLength(3);
  });
});
