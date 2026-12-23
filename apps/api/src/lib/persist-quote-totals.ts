import { prisma } from "@tripeseats/database";

import { calculateQuoteTotals } from "./quote-totals";
import { parseConsumptionBands, parseIncrementChart, traysForBandedItem } from "./consumption-bands";
import { type DbClient, withTx } from "./db-client";

/**
 * Recalculate quote totals from the line items as stored.
 *
 * Package tier is chosen by the user in the quote builder. We do NOT re-match
 * the tier from guest count here — the stored unitPrice / appliedTier is the
 * user's selection and must survive guest count changes and reloads.
 */
export async function persistQuoteTotals(quoteId: string, db: DbClient = prisma) {
  const quote = await db.quote.findUnique({
    where: { id: quoteId },
    select: {
      id: true,
      catererId: true,
      taxRate: true,
      depositPct: true,
      lineItems: {
        select: {
          id: true,
          unitType: true,
          appliedTier: true,
          appliedTierLabel: true,
          packageId: true,
          unitPrice: true,
          quantity: true,
          category: true,
          menuItem: { select: { consumptionBands: true } }
        }
      },
      event: {
        select: {
          guestCountEstimate: true,
          customerType: true
        }
      }
    }
  });
  if (!quote) return null;

  const guestCount = quote.event?.guestCountEstimate ?? 0;
  // Caterer-specific increment chart (100 / 110 / 120 by default).
  const caterer = await db.caterer.findUnique({
    where: { id: quote.catererId },
    select: { consumptionIncrements: true }
  });
  const chart = parseIncrementChart(caterer?.consumptionIncrements);

  // Banded tray items (sheet "Increase By" rule): trays = guests ÷ adjusted Qty.
  // Count selected banded tray items per category first (drives the ×1 / ×1.1 / ×1.2 rule).
  // Any item with bands in Settings is tray-driven, whatever unit was picked (per head or by tray).
  const isBandedTray = (item: (typeof quote.lineItems)[number]) =>
    item.category !== "equipment" && parseConsumptionBands(item.menuItem?.consumptionBands) !== null;

  const bandedCountByCategory = new Map<string, number>();
  for (const item of quote.lineItems) {
    if (!isBandedTray(item)) continue;
    bandedCountByCategory.set(item.category, (bandedCountByCategory.get(item.category) ?? 0) + 1);
  }

  const trayQtyUpdates: { id: string; quantity: number; unitType?: "by_tray" }[] = [];
  const lineItemsWithTrays = quote.lineItems.map((item) => {
    if (!isBandedTray(item)) return item;
    const trays = traysForBandedItem(
      parseConsumptionBands(item.menuItem?.consumptionBands),
      guestCount,
      bandedCountByCategory.get(item.category) ?? 1,
      chart
    );
    if (trays === null) return item;
    const needsUnit = item.unitType !== "by_tray";
    if (needsUnit || Math.abs(item.quantity - trays) > 1e-9) {
      trayQtyUpdates.push({ id: item.id, quantity: trays, ...(needsUnit ? { unitType: "by_tray" as const } : {}) });
    }
    return { ...item, quantity: trays, unitType: "by_tray" as const };
  });

  const { grandTotal } = calculateQuoteTotals(
    lineItemsWithTrays,
    quote.taxRate,
    quote.depositPct,
    guestCount
  );

  await withTx(db, async (tx) => {
    for (const update of trayQtyUpdates) {
      await tx.quoteLineItem.update({
        where: { id: update.id },
        data: { quantity: update.quantity, ...(update.unitType ? { unitType: update.unitType } : {}) }
      });
    }
    await tx.quote.update({
      where: { id: quoteId },
      data: { totalAmount: grandTotal }
    });
  });

  const refreshed = await db.quote.findUnique({
    where: { id: quoteId },
    select: {
      id: true,
      revision: true,
      taxRate: true,
      depositPct: true,
      totalAmount: true,
      lineItems: {
        orderBy: { createdAt: "asc" },
        include: {
          menuItem: { select: { consumptionBands: true } },
          package: {
            include: {
              tiers: { orderBy: { minGuests: "asc" } },
              items: { orderBy: { sortOrder: "asc" } }
            }
          }
        }
      },
      event: {
        select: {
          guestCountEstimate: true,
          customerType: true
        }
      }
    }
  });

  if (!refreshed) return null;

  return {
    ...refreshed,
    guestCount: refreshed.event?.guestCountEstimate ?? 0
  };
}
