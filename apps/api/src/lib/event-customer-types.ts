export const EVENT_TYPE_VALUES = [
  "delivery",
  "pickup",
  "order_by_tray",
  "full_service"
] as const;

export type EventTypeValue = (typeof EVENT_TYPE_VALUES)[number];

export const SERVICE_TYPE_VALUES = ["full_service", "order_by_tray"] as const;
export type ServiceTypeValue = (typeof SERVICE_TYPE_VALUES)[number];

export const ORDER_MODE_VALUES = ["delivery", "pickup"] as const;
export type OrderModeValue = (typeof ORDER_MODE_VALUES)[number];

export const EVENT_TYPE_LABELS: Record<EventTypeValue, string> = {
  delivery: "Catering By tray Delivery",
  pickup: "Catering By tray Pickup",
  order_by_tray: "Catering per Head",
  full_service: "Full Service Catering (Food + Setup)"
};

export const SERVICE_TYPE_LABELS: Record<ServiceTypeValue, string> = {
  full_service: "Full Service Catering (Food + Setup)",
  order_by_tray: "Catering per Head"
};

export const ORDER_MODE_LABELS: Record<OrderModeValue, string> = {
  delivery: "Delivery",
  pickup: "Pickup"
};

export const PRICING_MODEL_VALUES = ["by_tray", "per_head"] as const;
export type PricingModelValue = (typeof PRICING_MODEL_VALUES)[number];

export const PRICING_MODEL_LABELS: Record<PricingModelValue, string> = {
  by_tray: "By tray",
  per_head: "Per head"
};

/**
 * Default pricing model per event type. Quote can override via Quote.pricingModel.
 * Edit here to change defaults; existing quotes with pricingModel null follow this map.
 */
export const DEFAULT_PRICING_MODEL_BY_EVENT_TYPE: Record<EventTypeValue, PricingModelValue> = {
  delivery: "by_tray",
  pickup: "by_tray",
  order_by_tray: "per_head",
  full_service: "per_head"
};

/** Quote pricing model: explicit override wins, else event-type default. */
export function resolvePricingModel(
  override: string | null | undefined,
  eventType: string | null | undefined
): PricingModelValue {
  if (override && (PRICING_MODEL_VALUES as readonly string[]).includes(override)) {
    return override as PricingModelValue;
  }
  if (eventType && isEventType(eventType)) {
    return DEFAULT_PRICING_MODEL_BY_EVENT_TYPE[eventType];
  }
  return "per_head";
}

export function isPricingModel(value: string): value is PricingModelValue {
  return (PRICING_MODEL_VALUES as readonly string[]).includes(value);
}

export const CUSTOMER_TYPE_VALUES = ["b2b", "b2c"] as const;

export type CustomerTypeValue = (typeof CUSTOMER_TYPE_VALUES)[number];

export const CUSTOMER_TYPE_LABELS: Record<CustomerTypeValue, string> = {
  b2b: "Banquet Halls",
  b2c: "Individual customer"
};

export function isEventType(value: string): value is EventTypeValue {
  return (EVENT_TYPE_VALUES as readonly string[]).includes(value);
}

export function isServiceType(value: string): value is ServiceTypeValue {
  return (SERVICE_TYPE_VALUES as readonly string[]).includes(value);
}

export function isOrderMode(value: string): value is OrderModeValue {
  return (ORDER_MODE_VALUES as readonly string[]).includes(value);
}

export function isCustomerType(value: string): value is CustomerTypeValue {
  return (CUSTOMER_TYPE_VALUES as readonly string[]).includes(value);
}

export function formatEventType(value: string): string {
  return EVENT_TYPE_LABELS[value as EventTypeValue] ?? value;
}

export function formatServiceType(value: string): string {
  return SERVICE_TYPE_LABELS[value as ServiceTypeValue] ?? value;
}

export function formatOrderMode(value: string): string {
  return ORDER_MODE_LABELS[value as OrderModeValue] ?? value;
}

export function eventTypeTitle(value: EventTypeValue): string {
  return EVENT_TYPE_LABELS[value];
}

/** Display label combining service type + order mode for event headers. */
export function formatEventServiceLabel(
  serviceType: ServiceTypeValue,
  orderMode: OrderModeValue
): string {
  return `${formatServiceType(serviceType)} · ${formatOrderMode(orderMode)}`;
}

/** Keep legacy eventType column in sync when serviceType/orderMode change. */
export function syncLegacyEventType(
  serviceType: ServiceTypeValue,
  orderMode: OrderModeValue
): EventTypeValue {
  if (serviceType === "full_service") return "full_service";
  if (orderMode === "pickup") return "pickup";
  return "order_by_tray";
}

/** Map legacy eventType row to serviceType + orderMode (migration / reads). */
export function legacyEventToServiceFields(eventType: EventTypeValue): {
  serviceType: ServiceTypeValue;
  orderMode: OrderModeValue;
} {
  switch (eventType) {
    case "full_service":
      return { serviceType: "full_service", orderMode: "delivery" };
    case "pickup":
      return { serviceType: "order_by_tray", orderMode: "pickup" };
    case "order_by_tray":
      return { serviceType: "order_by_tray", orderMode: "delivery" };
    case "delivery":
    default:
      return { serviceType: "order_by_tray", orderMode: "delivery" };
  }
}
