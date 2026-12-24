import type { Prisma } from "@tripeseats/database";

import { calculateQuoteTotals } from "./quote-totals";
import { eventTypeTitle, resolvePricingModel } from "./event-customer-types";
import { normalizePackageSelections } from "./package-selections";
import { isValidCategorySlug } from "./menu-categories";
import { parseConsumptionBands } from "./consumption-bands";

export const quoteInclude = {
  lineItems: {
    orderBy: { createdAt: "asc" as const },
    include: {
          menuItem: { select: { consumptionBands: true } },
          package: {
            include: {
              tiers: { orderBy: { minGuests: "asc" as const } },
              items: { orderBy: { sortOrder: "asc" as const } },
              kitchenQtys: { orderBy: [{ guestBand: "asc" as const }, { category: "asc" as const }] }
            }
          }
    }
  },
  event: { include: { primaryGuest: true } }
} satisfies Prisma.QuoteInclude;

/** Builder batch — no nested event (fetched in parallel on the route). */
export const quoteBuilderInclude = {
  lineItems: quoteInclude.lineItems
} satisfies Prisma.QuoteInclude;

export type QuoteWithRelations = Prisma.QuoteGetPayload<{ include: typeof quoteInclude }>;
type QuoteLineItem = QuoteWithRelations["lineItems"][number];
type QuoteStatus = QuoteWithRelations["status"];
type ItemCategory = string;
type QuoteUnit = QuoteLineItem["unitType"];

type PackageNested = NonNullable<QuoteLineItem["package"]>;
/** Mutation paths may omit kitchenQtys; serialize defaults to []. */
type PackageForSerialize = Omit<PackageNested, "kitchenQtys"> & {
  kitchenQtys?: PackageNested["kitchenQtys"];
};
type LineItemForSerialize = Omit<QuoteLineItem, "package" | "menuItem"> & {
  package: PackageForSerialize | null;
  menuItem?: { consumptionBands: unknown } | null;
};

export function serializeLineItem(item: LineItemForSerialize) {
  return {
    id: item.id,
    quoteId: item.quoteId,
    menuItemId: item.menuItemId,
    packageId: item.packageId,
    category: item.category,
    name: item.name,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    unitType: item.unitType,
    /** Sheet band qtys for tray items (null for normal items). */
    consumptionBands: parseConsumptionBands(item.menuItem?.consumptionBands),
    appliedTier: item.appliedTier,
    appliedTierLabel: item.appliedTierLabel,
    notes: item.notes,
    package: item.package
      ? {
          id: item.package.id,
          name: item.package.name,
          minGuests: item.package.minGuests,
          tiers: item.package.tiers.map((t) => ({
            id: t.id,
            customerType: t.customerType,
            minGuests: t.minGuests,
            maxGuests: t.maxGuests,
            pricePerHead: t.pricePerHead
          })),
          items: item.package.items.map((i) => ({
            id: i.id,
            label: i.label,
            quantity: i.quantity,
            sortOrder: i.sortOrder
          })),
          kitchenQtys: (item.package.kitchenQtys ?? []).map((row) => ({
            guestBand: row.guestBand,
            category: row.category,
            quantity: row.quantity
          }))
        }
      : null
  };
}

export type QuoteTotalsPatchSource = {
  id: string;
  revision?: number;
  taxRate: number;
  depositPct: number;
  totalAmount: number;
  lineItems: LineItemForSerialize[];
  guestCount: number;
};

/** Slim mutation response — line items + totals only (no nested event graph). */
export function serializeQuoteTotalsPatch(quote: QuoteTotalsPatchSource) {
  const totals = calculateQuoteTotals(
    quote.lineItems,
    quote.taxRate,
    quote.depositPct,
    quote.guestCount
  );

  return {
    id: quote.id,
    revision: quote.revision ?? 0,
    totalAmount: quote.totalAmount,
    taxRate: quote.taxRate,
    depositPct: quote.depositPct,
    lineItems: quote.lineItems.map(serializeLineItem),
    totals
  };
}

export function serializeQuote(quote: QuoteWithRelations) {
  const guestCount = quote.event?.guestCountEstimate ?? 0;
  const totals = calculateQuoteTotals(
    quote.lineItems,
    quote.taxRate,
    quote.depositPct,
    guestCount
  );

  const g = quote.event?.primaryGuest;
  const guestName = g ? [g.firstName, g.lastName].filter(Boolean).join(" ") : null;

  return {
    id: quote.id,
    catererId: quote.catererId,
    eventId: quote.eventId,
    status: quote.status,
    notes: quote.notes,
    taxRate: quote.taxRate,
    depositPct: quote.depositPct,
    dueDate: quote.dueDate?.toISOString() ?? null,
    totalAmount: quote.totalAmount,
    revision: quote.revision ?? 0,
    packageSelections: normalizePackageSelections(quote.packageSelections),
    pricingModelOverride: quote.pricingModel ?? null,
    pricingModel: resolvePricingModel(quote.pricingModel, quote.event?.eventType),
    createdAt: quote.createdAt.toISOString(),
    updatedAt: quote.updatedAt.toISOString(),
    lineItems: quote.lineItems.map(serializeLineItem),
    totals,
    event: quote.event
      ? {
          id: quote.event.id,
          title: quote.event.title,
          eventType: quote.event.eventType,
          eventTypeLabel: eventTypeTitle(quote.event.eventType),
          customerType: quote.event.customerType,
          status: quote.event.status,
          eventDate: quote.event.eventDate.toISOString(),
          startTime: quote.event.startTime?.toISOString() ?? null,
          endTime: quote.event.endTime?.toISOString() ?? null,
          guestCountEstimate: quote.event.guestCountEstimate,
          venueAddress: quote.event.venueAddress,
          venueName: quote.event.venueName,
          guestName,
          primaryGuest: g
            ? {
                id: g.id,
                firstName: g.firstName,
                lastName: g.lastName,
                email: g.email,
                phone: g.phone
              }
            : null
        }
      : undefined
  };
}

export function parseQuoteStatus(value: unknown): QuoteStatus | null {
  if (
    value === "draft" ||
    value === "sending" ||
    value === "send_failed" ||
    value === "sent" ||
    value === "accepted" ||
    value === "declined" ||
    value === "archived"
  ) {
    return value;
  }
  return null;
}

/**
 * Category slug from request input. Shape only: built-in or caterer-defined is checked
 * against the menu_categories table by the caller (categoryExistsForCaterer).
 */
export function parseItemCategory(value: unknown): ItemCategory | null {
  return isValidCategorySlug(value) ? value : null;
}

export function parseQuoteUnit(value: unknown): QuoteUnit | null {
  if (
    value === "per_head" ||
    value === "by_tray" ||
    value === "flat" ||
    value === "per_piece" ||
    value === "tiered_per_head"
  ) {
    return value;
  }
  return null;
}
