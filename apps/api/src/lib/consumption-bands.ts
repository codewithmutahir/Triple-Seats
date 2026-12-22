/**
 * Tray-item consumption math (from the sheet):
 *
 *   Qty          = band base qty for guest band × category increase multiplier
 *   Multiplier   = 1 item → ×1.0, 2 items → ×1.1, 3+ items → ×1.2 (same category)
 *   Per person   = price ÷ Qty
 *   Total trays  = guests ÷ Qty
 *   Value        = Per person × guests  (= trays × price)
 *
 * Guest bands are the sheet's 200-250 … 451-500 columns. Keys are the band start.
 */

export const GUEST_BANDS = [
  { start: 200, end: 250 },
  { start: 251, end: 300 },
  { start: 301, end: 350 },
  { start: 351, end: 400 },
  { start: 401, end: 450 },
  { start: 451, end: 500 }
] as const;

/** Band key (band start, as string) for a guest count, or null if outside all bands. */
export function bandKeyForGuests(guests: number): string | null {
  const band = GUEST_BANDS.find((b) => guests >= b.start && guests <= b.end);
  return band ? String(band.start) : null;
}

/** Multiplier applied to the band qty when a category has `selectedItemCount` items. */
export function categoryIncreaseMultiplier(selectedItemCount: number): number {
  if (selectedItemCount >= 3) return 1.2;
  if (selectedItemCount === 2) return 1.1;
  return 1;
}

/** Adjusted Qty = band base qty × category multiplier. */
export function adjustedQty(baseQty: number, selectedItemCount: number): number {
  return baseQty * categoryIncreaseMultiplier(selectedItemCount);
}

/** Per-person rate = price ÷ adjusted Qty (not rounded — round only for display). */
export function perPersonRate(price: number, baseQty: number, selectedItemCount: number): number {
  const qty = adjustedQty(baseQty, selectedItemCount);
  if (qty <= 0) return 0;
  return price / qty;
}

/** Item value for the guest count = per-person rate × guests, rounded to cents. */
export function consumptionItemValue(
  price: number,
  baseQty: number,
  selectedItemCount: number,
  guests: number
): number {
  const value = perPersonRate(price, baseQty, selectedItemCount) * Math.max(0, guests);
  return Math.round(value * 100) / 100;
}

/** Validate stored JSON bands. Returns only positive numeric entries keyed by band start. */
export function parseConsumptionBands(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, number> = {};
  for (const band of GUEST_BANDS) {
    const key = String(band.start);
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Trays needed for a banded tray item = guests ÷ adjusted Qty.
 * Returns null when the item has no base qty for this guest count (keep stored qty).
 */
export function traysForBandedItem(
  bands: Record<string, number> | null,
  guests: number,
  selectedItemCount: number
): number | null {
  const key = bandKeyForGuests(guests);
  if (!bands || !key) return null;
  const base = bands[key];
  if (!base) return null;
  const qty = adjustedQty(base, selectedItemCount);
  if (qty <= 0) return null;
  return guests / qty;
}
