/**
 * Tray consumption preview (mirrors apps/api/src/lib/consumption-bands.ts).
 * Per person = price ÷ (band base qty × category multiplier). Total = per person × guests.
 * The multiplier comes from the caterer's increment chart (Settings > Per Head).
 */
export const GUEST_BAND_STARTS = ["200", "251", "301", "351", "401", "451"] as const;

export type ConsumptionBands = Partial<Record<(typeof GUEST_BAND_STARTS)[number], number>>;

/** Increment chart in percent: 1 item, 2 items, 3 or more items in the same category. */
export type IncrementChart = { one: number; two: number; threePlus: number };

export const DEFAULT_INCREMENT_CHART: IncrementChart = { one: 100, two: 110, threePlus: 120 };

export function bandKeyForGuests(guests: number): string | null {
  const starts = [200, 251, 301, 351, 401, 451];
  const ends = [250, 300, 350, 400, 450, 500];
  const idx = starts.findIndex((s, i) => guests >= s && guests <= ends[i]);
  return idx >= 0 ? String(starts[idx]) : null;
}

export function categoryIncreaseMultiplier(
  selectedItemCount: number,
  chart: IncrementChart = DEFAULT_INCREMENT_CHART
): number {
  if (selectedItemCount >= 3) return chart.threePlus / 100;
  if (selectedItemCount === 2) return chart.two / 100;
  return chart.one / 100;
}

/** Base qty for this guest count, or null if the item has no band for it. */
export function bandBaseQty(bands: ConsumptionBands | null | undefined, guests: number): number | null {
  const key = bandKeyForGuests(guests);
  if (!bands || !key) return null;
  const base = bands[key as keyof ConsumptionBands];
  return typeof base === "number" && base > 0 ? base : null;
}

/** Per-person rate for a banded tray item; null when no band applies. */
export function bandedPerPerson(
  price: number,
  bands: ConsumptionBands | null | undefined,
  guests: number,
  selectedItemCount: number,
  chart: IncrementChart = DEFAULT_INCREMENT_CHART
): number | null {
  const base = bandBaseQty(bands, guests);
  if (base === null) return null;
  const qty = base * categoryIncreaseMultiplier(selectedItemCount, chart);
  return qty > 0 ? price / qty : null;
}
