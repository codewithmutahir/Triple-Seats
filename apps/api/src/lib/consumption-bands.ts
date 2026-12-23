/**
 * Tray consumption math (from the sheet):
 *
 *   Qty          = band base qty for guest band × category increase multiplier
 *   Multiplier   = from the caterer's increment chart (default 1 item 100%, 2 items 110%, 3+ items 120%)
 *   Per person   = price ÷ adjusted qty
 *   Total trays  = guests ÷ adjusted qty
 *   Value        = per person × guests  (= trays × price)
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

/** Increment chart in percent: 1 item, 2 items, 3 or more items in the same category. */
export type IncrementChart = { one: number; two: number; threePlus: number };

export const DEFAULT_INCREMENT_CHART: IncrementChart = { one: 100, two: 110, threePlus: 120 };

const PERCENT_MIN = 100;
const PERCENT_MAX = 300;

/** Parse stored JSON. Anything missing or out of range falls back to the default chart. */
export function parseIncrementChart(raw: unknown): IncrementChart {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return DEFAULT_INCREMENT_CHART;
  const r = raw as Record<string, unknown>;
  const pick = (key: keyof IncrementChart) => {
    const v = r[key];
    return typeof v === "number" && Number.isFinite(v) && v >= PERCENT_MIN && v <= PERCENT_MAX
      ? v
      : DEFAULT_INCREMENT_CHART[key];
  };
  return { one: pick("one"), two: pick("two"), threePlus: pick("threePlus") };
}

/** Band key (band start, as string) for a guest count, or null if outside all bands. */
export function bandKeyForGuests(guests: number): string | null {
  const band = GUEST_BANDS.find((b) => guests >= b.start && guests <= b.end);
  return band ? String(band.start) : null;
}

/** Multiplier applied to the band qty when a category has `selectedItemCount` items. */
export function categoryIncreaseMultiplier(
  selectedItemCount: number,
  chart: IncrementChart = DEFAULT_INCREMENT_CHART
): number {
  if (selectedItemCount >= 3) return chart.threePlus / 100;
  if (selectedItemCount === 2) return chart.two / 100;
  return chart.one / 100;
}

/** Adjusted Qty = band base qty × category multiplier. */
export function adjustedQty(
  baseQty: number,
  selectedItemCount: number,
  chart: IncrementChart = DEFAULT_INCREMENT_CHART
): number {
  return baseQty * categoryIncreaseMultiplier(selectedItemCount, chart);
}

/** Per-person rate = price ÷ adjusted Qty (not rounded — round only for display). */
export function perPersonRate(
  price: number,
  baseQty: number,
  selectedItemCount: number,
  chart: IncrementChart = DEFAULT_INCREMENT_CHART
): number {
  const qty = adjustedQty(baseQty, selectedItemCount, chart);
  if (qty <= 0) return 0;
  return price / qty;
}

/** Item value for the guest count = per-person rate × guests, rounded to cents. */
export function consumptionItemValue(
  price: number,
  baseQty: number,
  selectedItemCount: number,
  guests: number,
  chart: IncrementChart = DEFAULT_INCREMENT_CHART
): number {
  const value = perPersonRate(price, baseQty, selectedItemCount, chart) * Math.max(0, guests);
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
  selectedItemCount: number,
  chart: IncrementChart = DEFAULT_INCREMENT_CHART
): number | null {
  const key = bandKeyForGuests(guests);
  if (!bands || !key) return null;
  const base = bands[key];
  if (!base) return null;
  const qty = adjustedQty(base, selectedItemCount, chart);
  if (qty <= 0) return null;
  return guests / qty;
}
