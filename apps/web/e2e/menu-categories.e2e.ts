import { expect, test, type Page } from "@playwright/test";

import { markCategoryInUse, resetMock, useMockApi } from "./support/mock";

const categoriesPanel = (page: Page) => page.getByRole("region", { name: "Menu categories" });

/** One row of the categories list, matched by its visible name (built-ins also show a badge). */
const rowFor = (page: Page, label: string) =>
  categoriesPanel(page).getByRole("listitem").filter({ hasText: label });

async function openMenuTab(page: Page) {
  await page.goto("/dashboard/settings");
  await page.getByRole("tab", { name: "Menu" }).click();
  await expect(categoriesPanel(page)).toBeVisible();
}

async function addCategory(page: Page, label: string) {
  await categoriesPanel(page).getByLabel("New category").fill(label);
  await categoriesPanel(page).getByRole("button", { name: "Add category" }).click();
}

test.describe("settings: menu categories", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await useMockApi(context, baseURL!);
    await resetMock({ count: 0 });
  });

  test("built-in categories are listed with their labels", async ({ page }) => {
    await openMenuTab(page);
    const panel = categoriesPanel(page);
    await expect(rowFor(page, "Appetizers")).toBeVisible();
    await expect(rowFor(page, "Equipment")).toBeVisible();
    await expect(panel.getByText("Built-in").first()).toBeVisible();
  });

  test("adding a custom category shows it in the list", async ({ page }) => {
    await openMenuTab(page);
    await addCategory(page, "Event Snacks");
    await expect(categoriesPanel(page).getByText("Event Snacks", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Menu categories" }).getByLabel("New category")).toHaveValue("");
  });

  test("a duplicate name is refused before any request", async ({ page }) => {
    await openMenuTab(page);
    await addCategory(page, "Appetizers");
    await expect(page.getByText("A category with this name already exists")).toBeVisible();
    // Still only one Appetizers row.
    await expect(rowFor(page, "Appetizers")).toHaveCount(1);
  });

  test("renaming a custom category saves the new label", async ({ page }) => {
    await openMenuTab(page);
    await addCategory(page, "Event Snacks");
    await categoriesPanel(page).getByRole("button", { name: "Rename Event Snacks" }).click();
    const input = categoriesPanel(page).getByLabel("Rename Event Snacks");
    await input.fill("Party Snacks");
    await input.press("Enter");
    await expect(categoriesPanel(page).getByText("Party Snacks", { exact: true })).toBeVisible();
    await expect(categoriesPanel(page).getByText("Event Snacks", { exact: true })).toHaveCount(0);
  });

  test("deleting a custom category removes it after confirmation", async ({ page }) => {
    await openMenuTab(page);
    await addCategory(page, "Event Snacks");
    await expect(categoriesPanel(page).getByText("Event Snacks", { exact: true })).toBeVisible();

    page.once("dialog", (dialog) => dialog.accept());
    await categoriesPanel(page).getByRole("button", { name: "Delete Event Snacks" }).click();

    await expect(categoriesPanel(page).getByText("Event Snacks", { exact: true })).toHaveCount(0);
  });

  test("a category that is in use is not deleted and the row stays", async ({ page }) => {
    await markCategoryInUse("appetizer");
    await openMenuTab(page);

    page.once("dialog", (dialog) => dialog.accept());
    await categoriesPanel(page).getByRole("button", { name: "Delete Appetizers" }).click();

    await expect(page.getByText(/in use by menu items or quotes/)).toBeVisible();
    // Optimistic removal is rolled back on the 409.
    await expect(rowFor(page, "Appetizers")).toBeVisible();
  });

  test("cancelling the delete confirmation keeps the category", async ({ page }) => {
    await openMenuTab(page);
    await addCategory(page, "Event Snacks");
    await expect(categoriesPanel(page).getByText("Event Snacks", { exact: true })).toBeVisible();

    page.once("dialog", (dialog) => dialog.dismiss());
    await categoriesPanel(page).getByRole("button", { name: "Delete Event Snacks" }).click();

    await expect(categoriesPanel(page).getByText("Event Snacks", { exact: true })).toBeVisible();
  });
});
