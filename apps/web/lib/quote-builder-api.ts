import type { MenuCategory } from "@/lib/menu-categories";
import { apiFetchJson } from "@/lib/api-client";
import { supportsApiFeature } from "@/lib/api-features";
import { quoteAnalytics } from "@/lib/quote-analytics";
import {
  type CateringPackage,
  type ItemCategory,
  type MenuItem,
  type Quote
} from "@/components/quote/types";
import type { MenuPreferenceEntry } from "@/lib/menu-preference-types";

export type QuoteBuilderMenuPreference = MenuPreferenceEntry & {
  id?: string;
  eventId?: string;
  packageId?: string;
};

export type QuoteBuilderPayload = {
  quote: Quote;
  packages: CateringPackage[];
  menuItemsByCategory: Partial<Record<ItemCategory, MenuItem[]>>;
  /** Built-ins + caterer-defined categories, in display order. */
  menuCategories?: MenuCategory[];
  menuPreferences?: QuoteBuilderMenuPreference[];
  event?: {
    id: string;
    customerType?: "b2b" | "b2c" | string;
    status?: string;
    title?: string;
    eventType?: string;
    guestCountEstimate?: number;
  };
};

async function fetchQuoteBuilderLegacy(eventId: string) {
  const quotesRes = await apiFetchJson<{ items: Quote[] }>(
    `/api/quotes/event/${encodeURIComponent(eventId)}`
  );
  if (!quotesRes.ok) return quotesRes;

  let quote = quotesRes.data.items.find((item) => item.status !== "archived") ?? quotesRes.data.items[0];
  if (!quote) {
    const createRes = await apiFetchJson<{ quote: Quote }>("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId })
    });
    if (!createRes.ok) return createRes;
    quote = createRes.data.quote;
    quoteAnalytics.quoteCreated({
      eventId,
      quoteId: quote.id,
      hasPackage: quote.lineItems.some((item) => item.unitType === "tiered_per_head")
    });
  }

  const customerType = quote.event?.customerType ?? "b2c";
  const [packagesRes, categoriesRes] = await Promise.all([
    apiFetchJson<{ items: CateringPackage[] }>(
      `/api/packages?customerType=${encodeURIComponent(customerType)}`
    ),
    apiFetchJson<{ categories: MenuCategory[] }>("/api/menu-categories")
  ]);

  if (!packagesRes.ok) return packagesRes;
  if (!categoriesRes.ok) return categoriesRes;

  const menuCategories = categoriesRes.data.categories;
  const menuResults = await Promise.all(
    menuCategories.map((section) =>
      apiFetchJson<{ items: MenuItem[] }>(
        `/api/menu-items?category=${encodeURIComponent(section.slug)}`
      )
    )
  );

  const menuItemsByCategory: Partial<Record<ItemCategory, MenuItem[]>> = {};
  for (let i = 0; i < menuCategories.length; i++) {
    const section = menuCategories[i]!;
    const menuRes = menuResults[i]!;
    if (!menuRes.ok) return menuRes;
    menuItemsByCategory[section.slug] = menuRes.data.items;
  }

  return {
    ok: true as const,
    data: {
      quote,
      packages: packagesRes.data.items,
      menuItemsByCategory,
      menuCategories,
      menuPreferences: []
    }
  };
}

export async function fetchQuoteBuilder(eventId: string) {
  if (await supportsApiFeature("quoteBuilder")) {
    const batch = await apiFetchJson<QuoteBuilderPayload>(
      `/api/quotes/builder/${encodeURIComponent(eventId)}`
    );
    if (batch.ok && batch.data.quote) return batch;
    if (!batch.ok && batch.status !== 404) return batch;
  }
  return fetchQuoteBuilderLegacy(eventId);
}
