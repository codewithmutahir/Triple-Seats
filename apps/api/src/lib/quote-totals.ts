export type PackagePriceTierLike = {
  minGuests: number;
  maxGuests: number | null;
  pricePerHead: number;
  customerType?: "b2b" | "b2c";
};

export type QuoteLineItemLike = {
  unitPrice: number;
  quantity: number;
  unitType: string;
  category?: string;
  appliedTier?: number | null;
};

export type QuoteTotals = {
  subtotal: number;
  tax: number;
  grandTotal: number;
  deposit: number;
  balance: number;
};

/** Display tax rate without spurious rounding (e.g. 0.0875 → "8.75", not "8.8"). */
export function formatTaxRatePercent(taxRate: number): string {
  return (taxRate * 100).toFixed(2).replace(/\.?0+$/, "");
}

export function getActiveTier(
  tiers: PackagePriceTierLike[],
  guestCount: number,
  customerType: "b2b" | "b2c" = "b2c"
): PackagePriceTierLike | null {
  if (tiers.length === 0 || guestCount <= 0) return null;

  const matchesGuest = (tier: PackagePriceTierLike) =>
    guestCount >= tier.minGuests &&
    (tier.maxGuests === null || guestCount <= tier.maxGuests);

  const forCustomer = tiers.filter(
    (tier) => tier.customerType === customerType || tier.customerType == null
  );
  const pool = forCustomer.length > 0 ? forCustomer : tiers;

  return pool.find(matchesGuest) ?? null;
}

export function formatTierLabel(tier: PackagePriceTierLike): string {
  const range = tier.maxGuests
    ? `${tier.minGuests}-${tier.maxGuests}`
    : `${tier.minGuests}+`;
  return `${range} guests @ $${tier.pricePerHead}/person`;
}

export function formatTierRange(tier: PackagePriceTierLike): string {
  return tier.maxGuests ? `${tier.minGuests}-${tier.maxGuests}` : `${tier.minGuests}+`;
}

/** Guest count to use when a pricing tier is selected manually. */
export function guestCountForTier(tier: PackagePriceTierLike): number {
  return tier.minGuests;
}

export function tiersForCustomerType(
  tiers: PackagePriceTierLike[],
  customerType: "b2b" | "b2c" = "b2c"
): PackagePriceTierLike[] {
  const forCustomer = tiers.filter(
    (tier) => tier.customerType === customerType || tier.customerType == null
  );
  return forCustomer.length > 0 ? forCustomer : tiers;
}

export function findTierById(
  tiers: Array<PackagePriceTierLike & { id?: string }>,
  tierId: string | null | undefined
): (PackagePriceTierLike & { id?: string }) | null {
  if (!tierId) return null;
  return tiers.find((tier) => tier.id === tierId) ?? null;
}

export function findTierByPricePerHead(
  tiers: PackagePriceTierLike[],
  pricePerHead: number | null | undefined,
  customerType: "b2b" | "b2c" = "b2c"
): PackagePriceTierLike | null {
  if (pricePerHead == null) return null;
  const pool = tiersForCustomerType(tiers, customerType);
  return pool.find((tier) => tier.pricePerHead === pricePerHead) ?? null;
}

export function tiersEqual(a: PackagePriceTierLike, b: PackagePriceTierLike): boolean {
  return (
    a.minGuests === b.minGuests &&
    a.maxGuests === b.maxGuests &&
    a.pricePerHead === b.pricePerHead
  );
}

export function packageLineTotal(
  tier: PackagePriceTierLike | null,
  guestCount: number,
  quantity = 1
): number {
  if (!tier) return 0;
  return tier.pricePerHead * Math.max(0, guestCount) * quantity;
}

function tieredPricePerHead(item: QuoteLineItemLike): number {
  if (item.appliedTier != null) {
    return item.appliedTier;
  }
  return item.unitPrice;
}

export function calculateQuoteTotals(
  lineItems: QuoteLineItemLike[],
  taxRate: number,
  depositPct: number,
  guestCount: number
): QuoteTotals {
  const subtotal = lineItems.reduce((sum, item) => sum + lineItemTotal(item, guestCount), 0);

  const tax = subtotal * taxRate;
  const grandTotal = subtotal + tax;
  const deposit = grandTotal * depositPct;
  const balance = grandTotal - deposit;

  return { subtotal, tax, grandTotal, deposit, balance };
}

export function remainingBalanceAfterPayments(grandTotal: number, totalPaid: number): number {
  return Math.max(0, grandTotal - totalPaid);
}

/**
 * Per-head food items guest count se khud calculate hote hain.
 * Quantity yahan ignore hoti hai (hamesha 1 store hoti hai), taaki guest count x quantity double na ho.
 */
export function isGuestDrivenUnit(unitType: string, category?: string): boolean {
  return unitType === "per_head" && category !== "equipment";
}

/** Quantity jo DB me store honi chahiye, given unit + category. */
export function normalizeLineQuantity(
  unitType: string,
  quantity: number,
  category?: string
): number {
  if (isGuestDrivenUnit(unitType, category)) return 1;
  return Math.max(0, Number.isFinite(quantity) ? quantity : 1);
}

/**
 * Update ke baad quantity kya honi chahiye.
 * undefined = quantity na badle. Guest-driven rows hamesha 1; per-head se switch hone par bhi 1.
 */
export function resolveQuantityOnUpdate(
  existing: { unitType: string; category?: string },
  next: { unitType?: string; category?: string; quantity?: number }
): number | undefined {
  const nextUnit = next.unitType ?? existing.unitType;
  const nextCategory = next.category ?? existing.category;
  if (isGuestDrivenUnit(nextUnit, nextCategory)) return 1;
  if (typeof next.quantity === "number" && Number.isFinite(next.quantity)) {
    return Math.max(0, next.quantity);
  }
  if (isGuestDrivenUnit(existing.unitType, existing.category)) return 1;
  return undefined;
}

export function lineItemTotal(item: QuoteLineItemLike, guestCount: number): number {
  let unitType = item.unitType;
  if (item.category === "equipment" && unitType === "per_head") {
    unitType = "per_piece";
  }
  if (isGuestDrivenUnit(unitType, item.category)) {
    return item.unitPrice * Math.max(0, guestCount);
  }
  if (unitType === "tiered_per_head") {
    return tieredPricePerHead(item) * Math.max(0, guestCount) * item.quantity;
  }
  return item.unitPrice * item.quantity;
}

/** USD with thousands separators (US locale). */
export function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount);
}
