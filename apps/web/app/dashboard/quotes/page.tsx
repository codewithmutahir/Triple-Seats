"use client";

import { format } from "date-fns";
import {
  ArrowLeft,
  Check,
  ChefHat,
  ChevronUp,
  Copy,
  FileText,
  Loader2,
  Save,
  Send,
  Truck,
  Trash2,
  Users
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { AddItemPayload } from "@/components/quote/add-item-form";
import { PackagesSection, packageSummaryLabel } from "@/components/quote/packages-section";
import { PackageSelectionModal } from "@/components/quote/package-selection-modal";
import { QuoteSection } from "@/components/quote/quote-section";
import {
  buildCategoryLabels,
  buildMenuSectionGroups,
  buildMenuSections
} from "@/lib/menu-categories";
import {
  type ItemCategory,
  type CateringPackage,
  type MenuItem,
  type QuoteLineItem,
  type QuoteStatus
} from "@/components/quote/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  calculateQuoteTotals,
  formatTaxRatePercent,
  formatUsd,
  lineItemTotal
} from "@/lib/quote-totals";
import {
  DEFAULT_PRICING_MODEL_BY_EVENT_TYPE,
  PRICING_MODEL_LABELS,
  PRICING_MODEL_VALUES,
  formatCustomerType,
  formatEventType,
  type EventTypeValue,
  type PricingModelValue
} from "@/lib/event-customer-types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { formatEventDateWithTime } from "@/lib/event-datetime";
import { isPackageCoveredCategory, shouldShowQuoteCategory } from "@/lib/package-sections";
import { useQuoteBuilderMutations, useQuoteBuilderQuery } from "@/hooks/use-quote-builder";
import { api } from "@/lib/api";
import type { MenuPreferenceEntry } from "@/lib/menu-preference-types";
import { queryKeys } from "@/lib/query-keys";
import { buildExportPayloadFromBuilder, downloadPdfFromResponse } from "@/lib/quote-export";
import { parseApiError } from "@/lib/user-facing-error";
import { isForbiddenError } from "@/lib/api-error";
import { quoteAnalytics } from "@/lib/quote-analytics";
import { browserTimer } from "@/lib/perf";
import { cn } from "@/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function statusBadgeVariant(status: QuoteStatus) {
  switch (status) {
    case "sent":
      return "quoteSent" as const;
    case "accepted":
      return "quoteAccepted" as const;
    case "declined":
      return "quoteDeclined" as const;
    default:
      return "quoteDraft" as const;
  }
}

function statusLabel(status: QuoteStatus) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function eventStatusBadgeVariant(
  status: string
): "lead" | "booked" | "completed" | "discussion" | "lost" | "outline" {
  if (status === "lead") return "lead";
  if (status === "booked") return "booked";
  if (status === "completed") return "completed";
  if (status === "discussion") return "discussion";
  if (status === "lost") return "lost";
  return "outline";
}

function formatEventDate(iso: string) {
  try {
    return format(new Date(iso), "EEEE, MMM d, yyyy");
  } catch {
    return iso;
  }
}

type SettingsState = {
  taxRate: number;
  depositPct: number;
  notes: string;
  /** Quote override; null = follow event-type default. */
  pricingModelOverride: "by_tray" | "per_head" | null;
};

type SettingsSaveStatus = "idle" | "saving" | "saved" | "error";

type GlobalSaveStatus = "idle" | "saving" | "unsaved" | "error";

/** Categories allowed as à-la-carte sections on B2B quotes. */
const B2B_SECTION_CATEGORIES: ItemCategory[] = ["equipment", "delivery", "labor"];

function unitTypeSummary(item: QuoteLineItem, guestCount: number): string {
  if (item.unitType === "tiered_per_head") {
    return `× ${guestCount} guests`;
  }
  if (item.unitType === "per_head" && item.category !== "equipment") {
    return `× ${guestCount} guests`;
  }
  if (item.unitType === "per_piece" || (item.category === "equipment" && item.unitType === "per_head")) {
    return `(${item.quantity} pieces)`;
  }
  if (item.unitType === "by_tray") {
    const trayCount = Math.ceil(item.quantity);
    return trayCount === 1 ? "(1 tray)" : `(${trayCount} trays)`;
  }
  return "(flat)";
}

function QuoteBuilderPage() {
  const searchParams = useSearchParams();
  const eventId = searchParams.get("eventId");
  const qc = useQueryClient();

  const perfRef = useRef<ReturnType<typeof browserTimer> | null>(null);
  const perfEndedRef = useRef(false);
  if (!perfRef.current) {
    perfRef.current = browserTimer("quote-page");
    perfRef.current.step("mount");
  }

  const { data: builderData, isLoading: loading, error: queryError } = useQuoteBuilderQuery(eventId);
  const {
    addItemMutation,
    enqueueQuoteUpdate,
    saveQuoteSettingsMutation,
    addPackageMutation,
    removePackageMutation,
    updateGuestCountMutation,
    updatePackageTierMutation,
    duplicateMutation,
    selectPackageOptimistic,
    removePackageOptimistic,
    updateLineItemOptimistic,
    removeLineItemOptimistic,
    latestPackageIdRef,
    isItemMutating,
    isPackageMutating,
    isGuestCountMutating,
    pendingQuoteOpsCount,
    lineItemsSaveFailed,
    retryLineItemSaves,
    drainQuoteMutations,
    canWriteQuotes
  } = useQuoteBuilderMutations(eventId);

  const quote = builderData?.quote ?? null;

  const [editingLocation, setEditingLocation] = useState(false);
  const [locationNameDraft, setLocationNameDraft] = useState("");
  const [locationAddressDraft, setLocationAddressDraft] = useState("");

  const locationMutation = useMutation({
    mutationFn: (vals: { venueName: string | null; venueAddress: string | null }) =>
      api.events.update(eventId!, vals),
    onMutate: async (vals) => {
      const key = queryKeys.quotes.builder(eventId!);
      await qc.cancelQueries({ queryKey: key });
      const snapshot = qc.getQueryData(key);
      qc.setQueryData(key, (old: typeof builderData) =>
        old?.quote
          ? { ...old, quote: { ...old.quote, event: { ...old.quote.event, ...vals } } }
          : old
      );
      return { snapshot };
    },
    onError: (_err, _vals, ctx) => {
      if (ctx?.snapshot !== undefined) {
        qc.setQueryData(queryKeys.quotes.builder(eventId!), ctx.snapshot);
      }
      toast.error("Location save failed — changes reverted");
    }
  });

  function startEditingLocation() {
    setLocationNameDraft(quote?.event?.venueName ?? "");
    setLocationAddressDraft(quote?.event?.venueAddress ?? "");
    setEditingLocation(true);
  }

  function saveLocation() {
    setEditingLocation(false);
    const venueName = locationNameDraft.trim() || null;
    const venueAddress = locationAddressDraft.trim() || null;
    if (venueName === (quote?.event?.venueName ?? null) && venueAddress === (quote?.event?.venueAddress ?? null)) {
      return;
    }
    locationMutation.mutate({ venueName, venueAddress });
  }

  const lineItems = quote?.lineItems ?? [];
  const packages = (builderData?.packages ?? []) as CateringPackage[];
  const menuItemsByCategory = (builderData?.menuItemsByCategory ?? {}) as Partial<
    Record<ItemCategory, MenuItem[]>
  >;
  const menuPreferences = builderData?.menuPreferences ?? [];
  // Category list from the caterer (built-ins + custom); drives sections, groups and labels.
  const menuCategories = useMemo(() => builderData?.menuCategories ?? [], [builderData?.menuCategories]);
  const menuSections = useMemo(() => buildMenuSections(menuCategories), [menuCategories]);
  const menuSectionGroups = useMemo(() => buildMenuSectionGroups(menuCategories), [menuCategories]);
  const categoryLabels = useMemo(() => buildCategoryLabels(menuCategories), [menuCategories]);
  const packagesLoading = loading;
  const error = queryError?.message ?? null;

  const [pdfLoading, setPdfLoading] = useState(false);
  const [kitchenSheetLoading, setKitchenSheetLoading] = useState(false);
  const [laborSheetLoading, setLaborSheetLoading] = useState(false);
  const [sendLoading, setSendLoading] = useState(false);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);
  const [settingsSaveStatus, setSettingsSaveStatus] = useState<SettingsSaveStatus>("idle");
  const [saveFailed, setSaveFailed] = useState(false);

  const [packageModalOpen, setPackageModalOpen] = useState(false);
  const [packageModalMode, setPackageModalMode] = useState<"add" | "edit">("add");
  const [pendingPackageId, setPendingPackageId] = useState<string | null>(null);
  const [pendingTierId, setPendingTierId] = useState<string | undefined>();
  const [packageModalConfirming, setPackageModalConfirming] = useState(false);
  const [removePackageConfirmOpen, setRemovePackageConfirmOpen] = useState(false);

  const [settingsState, setSettingsState] = useState<SettingsState>({
    taxRate: 0.0875,
    depositPct: 0.5,
    notes: "",
    pricingModelOverride: null
  });
  const [settingsDueDate, setSettingsDueDate] = useState<Date | undefined>();

  const [deliveryDistance, setDeliveryDistance] = useState("");
  const [deliveryRate, setDeliveryRate] = useState("");

  // Sections default to open (see isOpen below); custom categories need no entry here.
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  const quoteLoadedRef = useRef<string | null>(null);
  const quoteCreatedTrackedRef = useRef<string | null>(null);
  const quoteOpenedTrackedRef = useRef<string | null>(null);

  const [selectedPkgId, setSelectedPkgId] = useState<string | null>(null);

  const cachedGuestCount = quote?.event?.guestCountEstimate ?? 0;
  const [liveGuestCount, setLiveGuestCount] = useState(cachedGuestCount);

  useEffect(() => {
    setLiveGuestCount(quote?.event?.guestCountEstimate ?? 0);
  }, [quote?.event?.guestCountEstimate]);

  const handleGuestCountPreview = useCallback((count: number) => {
    setLiveGuestCount(count);
  }, []);

  const packageLineItem = useMemo(() => {
    const packageLines = lineItems.filter((item) => item.unitType === "tiered_per_head");
    if (packageLines.length === 0) return null;
    const inFlight = packageLines.find((item) => item.id.startsWith("temp_pkg_"));
    return inFlight ?? packageLines[packageLines.length - 1]!;
  }, [lineItems]);

  const selectedPackage = useMemo(
    () => (selectedPkgId ? (packages.find((p) => p.id === selectedPkgId) ?? null) : null),
    [selectedPkgId, packages]
  );

  const packageIncludedItems =
    selectedPackage?.items ?? packageLineItem?.package?.items ?? undefined;

  const savingPackageId =
    addPackageMutation.isPending && addPackageMutation.variables?.packageId
      ? addPackageMutation.variables.packageId
      : null;

  const customerType = (
    quote?.event?.customerType ??
    builderData?.event?.customerType ??
    "b2c"
  ).toLowerCase() as "b2b" | "b2c";
  const isB2B = customerType === "b2b";

  const settingsDirty = useMemo(() => {
    if (!quote) return false;
    const nextDueDate = settingsDueDate ? settingsDueDate.toISOString() : null;
    const currentDueDate = quote.dueDate ? new Date(quote.dueDate).toISOString() : null;
    return (
      settingsState.taxRate !== quote.taxRate ||
      settingsState.depositPct !== quote.depositPct ||
      settingsState.pricingModelOverride !== (quote.pricingModelOverride ?? null) ||
      (settingsState.notes.trim() || "") !== (quote.notes ?? "") ||
      nextDueDate !== currentDueDate
    );
  }, [quote, settingsState, settingsDueDate]);

  /** B2B: packages + equipment/delivery/labor only — hide orphaned food line items from UI + totals. */
  const displayLineItems = useMemo(() => {
    if (!isB2B) return lineItems;
    return lineItems.filter(
      (item) =>
        item.unitType === "tiered_per_head" ||
        item.category === "equipment" ||
        item.category === "delivery" ||
        item.category === "labor"
    );
  }, [lineItems, isB2B]);

  const totals = useMemo(
    () =>
      calculateQuoteTotals(
        displayLineItems,
        settingsState.taxRate,
        settingsState.depositPct,
        liveGuestCount
      ),
    [displayLineItems, settingsState.taxRate, settingsState.depositPct, liveGuestCount]
  );

  const deliveryTotal = useMemo(() => {
    const d = parseFloat(deliveryDistance);
    const r = parseFloat(deliveryRate);
    if (!Number.isFinite(d) || !Number.isFinite(r)) return 0;
    return d * r;
  }, [deliveryDistance, deliveryRate]);

  useEffect(() => {
    if (!quote?.id) return;
    if (quoteLoadedRef.current === quote.id) return;
    quoteLoadedRef.current = quote.id;

    const initialPackageId =
      quote.lineItems.find((item) => item.unitType === "tiered_per_head")?.packageId ?? null;
    setSelectedPkgId(initialPackageId);
    latestPackageIdRef.current = initialPackageId;
  }, [quote?.id, quote?.lineItems, latestPackageIdRef]);

  useEffect(() => {
    if (!quote || !eventId) return;
    if (quoteCreatedTrackedRef.current === quote.id) return;

    const storageKey = `ph_quote_created_${quote.id}`;
    if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(storageKey)) {
      quoteCreatedTrackedRef.current = quote.id;
      return;
    }

    const ageMs = quote.createdAt ? Date.now() - new Date(quote.createdAt).getTime() : Number.POSITIVE_INFINITY;
    if (ageMs < 30_000) {
      quoteCreatedTrackedRef.current = quote.id;
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem(storageKey, "1");
      }
      quoteAnalytics.quoteCreated({
        eventId,
        quoteId: quote.id,
        hasPackage: lineItems.some((item) => item.unitType === "tiered_per_head")
      });
    }
  }, [quote, eventId, lineItems]);

  useEffect(() => {
    if (!quote || !eventId) return;
    if (quoteOpenedTrackedRef.current === quote.id) return;
    quoteOpenedTrackedRef.current = quote.id;
    quoteAnalytics.opened({
      eventId,
      quoteId: quote.id,
      status: quote.status,
      guestCount: liveGuestCount,
      lineItemCount: lineItems.length
    });
  }, [quote, eventId, liveGuestCount, lineItems.length]);

  useEffect(() => {
    if (!quote) return;
    setSettingsState({
      taxRate: quote.taxRate,
      depositPct: quote.depositPct,
      notes: quote.notes ?? "",
      pricingModelOverride: quote.pricingModelOverride ?? null
    });
    setSettingsDueDate(quote.dueDate ? new Date(quote.dueDate) : undefined);
    setSettingsSaveStatus("idle");
    setSaveFailed(false);
  }, [quote?.id]);

  const updateSetting = useCallback(<K extends keyof SettingsState>(key: K, value: SettingsState[K]) => {
    setSettingsState((prev) => ({ ...prev, [key]: value }));
    setSettingsSaveStatus("idle");
    setSaveFailed(false);
  }, []);

  const saveSettings = useCallback(async (): Promise<boolean> => {
    if (!quote || !settingsDirty) return true;

    setSettingsSaveStatus("saving");
    try {
      await saveQuoteSettingsMutation.mutateAsync({
        quoteId: quote.id,
        settings: {
          taxRate: settingsState.taxRate,
          depositPct: settingsState.depositPct,
          notes: settingsState.notes.trim() || null,
          dueDate: settingsDueDate ? settingsDueDate.toISOString() : null,
          pricingModel: settingsState.pricingModelOverride
        }
      });
      setSettingsSaveStatus("saved");
      setSaveFailed(false);
      window.setTimeout(() => setSettingsSaveStatus("idle"), 2000);
      return true;
    } catch {
      setSettingsSaveStatus("error");
      setSaveFailed(true);
      return false;
    }
  }, [
    quote,
    settingsDirty,
    settingsState,
    settingsDueDate,
    saveQuoteSettingsMutation
  ]);

  const retryLastSave = useCallback(async () => {
    if (lineItemsSaveFailed) {
      try {
        await retryLineItemSaves();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to save changes.";
        toast.error(message);
        return;
      }
    }
    const ok = await saveSettings();
    if (ok) setSaveFailed(false);
  }, [lineItemsSaveFailed, retryLineItemSaves, saveSettings]);

  const anyMutationPending =
    (pendingQuoteOpsCount > 0 && !lineItemsSaveFailed) ||
    pdfLoading ||
    kitchenSheetLoading ||
    laborSheetLoading ||
    sendLoading;

  const exportBlocked = pendingQuoteOpsCount > 0 || settingsDirty || lineItemsSaveFailed;

  const globalStatus: GlobalSaveStatus = (() => {
    if (lineItemsSaveFailed || saveFailed || settingsSaveStatus === "error") return "error";
    if (anyMutationPending) return "saving";
    if (settingsDirty) return "unsaved";
    return "idle";
  })();

  const warnUnsavedBeforeExport = useCallback(async (): Promise<boolean> => {
    if (!settingsDirty) return true;

    const confirmed = window.confirm(
      "You have unsaved quote settings (tax rate, deposit, notes, due date). " +
        "The PDF/email will use previously saved values. Save changes first?"
    );
    if (!confirmed) return true;

    return saveSettings();
  }, [settingsDirty, saveSettings]);

  const buildExportPayload = useCallback(() => buildExportPayloadFromBuilder(), []);

  const ensureExportReady = useCallback(async (): Promise<boolean> => {
    const canProceed = await warnUnsavedBeforeExport();
    if (!canProceed) return false;

    if (liveGuestCount < 1) {
      toast.error("Set a guest count of at least 1 before exporting.");
      return false;
    }

    try {
      await drainQuoteMutations();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Still saving changes — please try again.";
      toast.error(message);
      return false;
    }

    return true;
  }, [warnUnsavedBeforeExport, liveGuestCount, drainQuoteMutations]);

  useEffect(() => {
    if (perfEndedRef.current || loading || packagesLoading) return;
    if (quote) {
      perfEndedRef.current = true;
      perfRef.current?.step("render:complete");
      perfRef.current?.end();
    } else if (error) {
      perfEndedRef.current = true;
      perfRef.current?.end();
    }
  }, [quote, loading, packagesLoading, error]);

  const addLineItemOptimistic = useCallback(
    (category: ItemCategory, payload: AddItemPayload) => {
      if (!quote) return;

      const tempId = `temp_${Date.now()}`;
      const tempItem: QuoteLineItem = {
        id: tempId,
        quoteId: quote.id,
        menuItemId: payload.menuItemId ?? null,
        packageId: null,
        category,
        name: payload.name,
        quantity: payload.quantity,
        unitPrice: payload.unitPrice,
        unitType: payload.unitType,
        appliedTier: null,
        appliedTierLabel: null,
        notes: null
      };

      addItemMutation.mutate({
        quoteId: quote.id,
        item: {
          category,
          name: payload.name,
          quantity: payload.quantity,
          unitPrice: payload.unitPrice,
          unitType: payload.unitType,
          menuItemId: payload.menuItemId ?? null
        },
        tempItem
      });
    },
    [quote, addItemMutation]
  );

  const addDeliveryLine = useCallback(() => {
    if (!quote || deliveryTotal <= 0) return;
    const dist = parseFloat(deliveryDistance);
    const rate = parseFloat(deliveryRate);
    addLineItemOptimistic("delivery", {
      name: `Delivery (${dist} mi × ${formatUsd(rate)}/mi)`,
      quantity: 1,
      unitPrice: deliveryTotal,
      unitType: "flat"
    });
    quoteAnalytics.deliveryAdded({
      eventId: eventId ?? undefined,
      quoteId: quote.id,
      distance: dist,
      rate,
      total: deliveryTotal
    });
    setDeliveryDistance("");
    setDeliveryRate("");
  }, [quote, deliveryTotal, deliveryDistance, deliveryRate, addLineItemOptimistic, eventId]);

  const addPackageToQuote = useCallback(
    (packageId: string, tierId?: string) => {
      if (!quote) return;
      const pkg = packages.find((p) => p.id === packageId);
      if (!pkg) return;
      setPendingPackageId(packageId);
      setPendingTierId(tierId);
      setPackageModalMode("add");
      setPackageModalOpen(true);
    },
    [quote, packages]
  );

  const openEditPackageSelections = useCallback(() => {
    if (!selectedPkgId) return;
    setPendingPackageId(selectedPkgId);
    setPendingTierId(undefined);
    setPackageModalMode("edit");
    setPackageModalOpen(true);
  }, [selectedPkgId]);

  const modalPackage = useMemo(() => {
    const id = pendingPackageId ?? selectedPkgId;
    return id ? (packages.find((p) => p.id === id) ?? null) : null;
  }, [pendingPackageId, selectedPkgId, packages]);

  const menuPreviewItems = useMemo(
    () =>
      menuPreferences
        .map((p) => p.selectedItem?.trim())
        .filter((name): name is string => Boolean(name)),
    [menuPreferences]
  );

  const handlePackageModalConfirm = useCallback(
    async (preferences: MenuPreferenceEntry[]) => {
      if (!quote || !eventId || !modalPackage) return;

      const applyPrefsToCache = (prefs: MenuPreferenceEntry[]) => {
        qc.setQueryData(queryKeys.quotes.builder(eventId), (old: typeof builderData) => {
          if (!old) return old;
          return {
            ...old,
            menuPreferences: prefs.map((p) => ({
              ...p,
              eventId,
              packageId: modalPackage.id
            }))
          };
        });
        qc.setQueryData(queryKeys.events.menuPreferences(eventId), (old: unknown) => {
          if (!old || typeof old !== "object") return old;
          return {
            ...(old as Record<string, unknown>),
            preferences: prefs,
            configuredCount: prefs.length
          };
        });
      };

      async function savePrefsWithRetry(attempts = 3): Promise<void> {
        let lastError: unknown;
        for (let i = 0; i < attempts; i++) {
          try {
            await api.events.updateMenuPreferences(eventId!, { preferences });
            return;
          } catch (err) {
            lastError = err;
            const msg = err instanceof Error ? err.message : String(err);
            // Package op may still be committing — wait and retry
            if (/no package/i.test(msg) && i < attempts - 1) {
              await new Promise((r) => setTimeout(r, 400 * (i + 1)));
              continue;
            }
            throw err;
          }
        }
        throw lastError;
      }

      // Edit: optimistic UI, background save with retry
      if (packageModalMode === "edit") {
        const previousPrefs = menuPreferences;
        applyPrefsToCache(preferences);
        setPackageModalOpen(false);
        toast.success(`${modalPackage.name} menu selections saved`);

        void savePrefsWithRetry().catch((err) => {
          applyPrefsToCache(
            previousPrefs.map((p) => ({
              slotLabel: p.slotLabel,
              selectedItem: p.selectedItem
            }))
          );
          const msg = err instanceof Error ? err.message : "Failed to save menu selections";
          // Ignore transient "no package" if user already removed it
          if (/no package/i.test(msg)) return;
          toast.error(msg);
        });
        return;
      }

      // Add package: optimistic package + prefs in cache, then commit package BEFORE prefs
      setPackageModalConfirming(true);
      const selectedTier = pendingTierId
        ? (modalPackage.tiers.find((tier) => tier.id === pendingTierId) ?? null)
        : null;

      setSelectedPkgId(modalPackage.id);
      selectPackageOptimistic(modalPackage, packages, selectedTier);
      applyPrefsToCache(preferences);
      setPackageModalOpen(false);
      toast.success(`${modalPackage.name} added with menu selections`);

      quoteAnalytics.packageSelected({
        eventId,
        quoteId: quote.id,
        packageId: modalPackage.id,
        packageName: modalPackage.name,
        guestCount: liveGuestCount,
        tierPrice: selectedTier?.pricePerHead
      });

      try {
        await addPackageMutation.mutateAsync({
          quoteId: quote.id,
          packageId: modalPackage.id,
          tierId: pendingTierId
        });
        // A newer selection/removal may have superseded this add while we waited.
        if (latestPackageIdRef.current !== modalPackage.id) {
          return;
        }
        await savePrefsWithRetry();
        applyPrefsToCache(preferences);
      } catch (err) {
        setSelectedPkgId(latestPackageIdRef.current);
        const msg = err instanceof Error ? err.message : "Failed — please try again";
        toast.error(msg);
      } finally {
        setPackageModalConfirming(false);
      }
    },
    [
      quote,
      eventId,
      modalPackage,
      packageModalMode,
      pendingTierId,
      packages,
      selectPackageOptimistic,
      addPackageMutation,
      liveGuestCount,
      qc,
      builderData,
      latestPackageIdRef,
      menuPreferences
    ]
  );

  const selectPackageTier = useCallback(
    (_packageId: string, tier: CateringPackage["tiers"][number]) => {
      if (!quote) return;
      updatePackageTierMutation.mutate({ quoteId: quote.id, tierId: tier.id });
    },
    [quote, updatePackageTierMutation]
  );

  const removePackageFromQuote = useCallback(() => {
    if (!quote) return;
    quoteAnalytics.packageRemoved({
      eventId,
      quoteId: quote.id,
      packageId: selectedPkgId,
      packageName: selectedPackage?.name ?? null
    });
    setSelectedPkgId(null);
    removePackageOptimistic();
    removePackageMutation.mutate(quote.id, {
      onError: () => {
        setSelectedPkgId(latestPackageIdRef.current);
      },
      onSuccess: () => {
        if (eventId) {
          qc.setQueryData(queryKeys.quotes.builder(eventId), (old: typeof builderData) => {
            if (!old) return old;
            return { ...old, menuPreferences: [] };
          });
        }
      }
    });
    setRemovePackageConfirmOpen(false);
  }, [
    quote,
    eventId,
    selectedPkgId,
    selectedPackage,
    removePackageOptimistic,
    removePackageMutation,
    latestPackageIdRef,
    qc,
    builderData
  ]);

  const updateGuestCount = useCallback(
    (nextGuestCount: number) => {
      if (!quote) return;
      updateGuestCountMutation.mutate({ quoteId: quote.id, guestCount: nextGuestCount });
    },
    [quote, updateGuestCountMutation]
  );

  const saveDraft = useCallback(() => {
    if (!quote) return;
    quoteAnalytics.draftSaved({ eventId, quoteId: quote.id });
    void enqueueQuoteUpdate({ quoteId: quote.id, data: { status: "draft" } }).then(() =>
      toast.success("Draft saved.")
    );
  }, [quote, eventId, enqueueQuoteUpdate]);

  const duplicateQuote = useCallback(() => {
    if (!quote) return;
    duplicateMutation.mutate(quote.id);
  }, [quote, duplicateMutation]);

  const duplicateLoading = duplicateMutation.isPending;

  const handleGeneratePDF = useCallback(async () => {
    if (!quote || pdfLoading) return;

    const canProceed = await ensureExportReady();
    if (!canProceed) return;

    setPdfLoading(true);
    try {
      const res = await api.quotes.pdf(quote.id, buildExportPayload());
      if (!res.ok) {
        if (res.status === 403) return;
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(parseApiError(body, res.status, res.statusText));
        return;
      }
      const saved = await downloadPdfFromResponse(res, `quote-${quote.id}.pdf`);
      if (!saved.ok) {
        toast.error(
          saved.reason === "empty"
            ? "PDF download was empty. Please try again."
            : "PDF download was invalid. Please try again."
        );
        return;
      }
      toast.success("PDF downloaded!");
      quoteAnalytics.pdfGenerated({
        eventId,
        quoteId: quote.id,
        grandTotal: totals.grandTotal
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate PDF";
      toast.error(message);
    } finally {
      setPdfLoading(false);
    }
  }, [quote, pdfLoading, ensureExportReady, buildExportPayload, eventId, totals.grandTotal]);

  const handleGenerateKitchenSheet = useCallback(async () => {
    if (!quote || kitchenSheetLoading) return;

    const canProceed = await ensureExportReady();
    if (!canProceed) return;

    setKitchenSheetLoading(true);
    try {
      const res = await api.quotes.kitchenSheet(quote.id, buildExportPayload());
      if (!res.ok) {
        if (res.status === 403) return;
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(parseApiError(body, res.status, res.statusText));
        return;
      }
      const saved = await downloadPdfFromResponse(res, `kitchen-sheet-${quote.id}.pdf`);
      if (!saved.ok) {
        toast.error(
          saved.reason === "empty"
            ? "Kitchen sheet download was empty. Please try again."
            : "Kitchen sheet download was invalid. Please try again."
        );
        return;
      }
      toast.success("Kitchen sheet downloaded!");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate kitchen sheet";
      toast.error(message);
    } finally {
      setKitchenSheetLoading(false);
    }
  }, [quote, kitchenSheetLoading, ensureExportReady, buildExportPayload]);

  const handleGenerateLaborSheet = useCallback(async () => {
    if (!quote || laborSheetLoading) return;

    const canProceed = await ensureExportReady();
    if (!canProceed) return;

    setLaborSheetLoading(true);
    try {
      const res = await api.quotes.laborSheet(quote.id, buildExportPayload());
      if (!res.ok) {
        if (res.status === 403) return;
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(parseApiError(body, res.status, res.statusText));
        return;
      }
      const saved = await downloadPdfFromResponse(res, `labor-sheet-${quote.id}.pdf`);
      if (!saved.ok) {
        toast.error(
          saved.reason === "empty"
            ? "Labor sheet download was empty. Please try again."
            : "Labor sheet download was invalid. Please try again."
        );
        return;
      }
      toast.success("Labor sheet downloaded!");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate labor sheet";
      toast.error(message);
    } finally {
      setLaborSheetLoading(false);
    }
  }, [quote, laborSheetLoading, ensureExportReady, buildExportPayload]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        void saveDraft();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saveDraft]);

  const itemsByCategory = useMemo(() => {
    const map = new Map<ItemCategory, QuoteLineItem[]>();
    for (const s of menuSections) {
      map.set(s.category, []);
    }
    map.set("delivery", []);
    for (const item of displayLineItems) {
      if (item.unitType === "tiered_per_head") continue;
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return map;
  }, [displayLineItems, menuSections]);

  const activeSummaryCategories = useMemo(() => {
    return menuSections.map((s) => s.category).filter(
      (cat) =>
        shouldShowQuoteCategory(cat, packageIncludedItems, customerType) &&
        displayLineItems.some((i) => i.category === cat && i.unitType !== "tiered_per_head")
    );
  }, [displayLineItems, packageIncludedItems, customerType, menuSections]);

  const visibleSectionGroups = useMemo(() => {
    // B2B: single Logistics/Staffing list — never food group headers
    if (isB2B) {
      return [
        {
          groupLabel: "Logistics & Staffing",
          categories: B2B_SECTION_CATEGORIES
        }
      ];
    }

    return menuSectionGroups.map((group) => ({
      ...group,
      categories: group.categories.filter((category) =>
        shouldShowQuoteCategory(category, packageIncludedItems, customerType)
      )
    })).filter((group) => group.categories.length > 0);
  }, [isB2B, packageIncludedItems, customerType, menuSectionGroups]);

  const summaryPanel = quote ? (
    <>
      <Card className="hidden w-full lg:block">
          <CardHeader>
            <CardTitle className="text-lg">Quote summary</CardTitle>
            <p className="text-sm text-muted-foreground">
              Guest count: <span className="font-medium text-foreground">{liveGuestCount}</span>
            </p>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
          {packageLineItem ? (
            <div>
              <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground">
                PACKAGES
              </p>
              <ul className="space-y-1">
                <li className="flex justify-between gap-2">
                  <span className="text-muted-foreground">
                    {packageSummaryLabel(packageLineItem, liveGuestCount)}
                  </span>
                  <span className="shrink-0 font-medium">
                    {formatUsd(
                      lineItemTotal(
                        displayLineItems.find((i) => i.id === packageLineItem.id) ?? packageLineItem,
                        liveGuestCount
                      )
                    )}
                  </span>
                </li>
              </ul>
            </div>
          ) : null}

          {activeSummaryCategories.map((cat) => {
            const items = lineItems.filter((i) => i.category === cat);
            return (
              <div key={cat}>
                <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground">
                  {categoryLabels[cat] ?? cat.toUpperCase()}
                </p>
                <ul className="space-y-1">
                  {items.map((item) => (
                    <li key={item.id} className="flex justify-between gap-2">
                      <span className="text-muted-foreground">
                        {item.name} {unitTypeSummary(item, liveGuestCount)}
                      </span>
                      <span className="shrink-0 font-medium">
                        {formatUsd(lineItemTotal(item, liveGuestCount, item.category))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}

          <div className="space-y-1 border-t pt-3">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatUsd(totals.subtotal)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Tax ({formatTaxRatePercent(settingsState.taxRate)}%)</span>
              <span>{formatUsd(totals.tax)}</span>
            </div>
          </div>

          <div className="flex justify-between border-t pt-3 text-base font-semibold">
            <span>Grand Total</span>
            <span>{formatUsd(totals.grandTotal)}</span>
          </div>

          <div className="space-y-1 border-t pt-3">
            <div className="flex justify-between">
              <span>Deposit ({Math.round(settingsState.depositPct * 100)}%)</span>
              <span>{formatUsd(totals.deposit)}</span>
            </div>
            <div className="flex justify-between font-medium">
              <span>Balance Due</span>
              <span>{formatUsd(totals.balance)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="lg:hidden">
        <Collapsible open={mobileSummaryOpen} onOpenChange={setMobileSummaryOpen}>
          <div className="fixed bottom-0 left-0 right-0 z-30 border-t bg-background shadow-lg">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium"
              >
                <span>Quote total: {formatUsd(totals.grandTotal)}</span>
                <ChevronUp
                  className={cn(
                    "h-4 w-4 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
                    mobileSummaryOpen && "rotate-180"
                  )}
                />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="max-h-[50vh] overflow-y-auto px-4 pb-4">
              {packageLineItem ? (
                <div className="mb-3">
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">PACKAGES</p>
                  <ul className="space-y-1 text-sm">
                    <li className="flex justify-between gap-2">
                      <span className="text-muted-foreground">
                        {packageSummaryLabel(packageLineItem, liveGuestCount)}
                      </span>
                      <span>
                        {formatUsd(
                          lineItemTotal(
                            displayLineItems.find((i) => i.id === packageLineItem.id) ??
                              packageLineItem,
                            liveGuestCount
                          )
                        )}
                      </span>
                    </li>
                  </ul>
                </div>
              ) : null}
              {activeSummaryCategories.map((cat) => {
                const items = lineItems.filter((i) => i.category === cat);
                return (
                  <div key={cat} className="mb-3">
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">
                      {categoryLabels[cat] ?? cat.toUpperCase()}
                    </p>
                    <ul className="space-y-1 text-sm">
                      {items.map((item) => (
                        <li key={item.id} className="flex justify-between gap-2">
                          <span className="text-muted-foreground">{item.name}</span>
                          <span>{formatUsd(lineItemTotal(item, liveGuestCount, item.category))}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
              <div className="flex justify-between border-t pt-2 font-semibold">
                <span>Grand Total</span>
                <span>{formatUsd(totals.grandTotal)}</span>
              </div>
            </CollapsibleContent>
          </div>
        </Collapsible>
      </div>
    </>
  ) : null;

  if (!eventId) {
    return (
      <div className="mx-auto max-w-lg p-8 text-center">
        <p className="text-muted-foreground">Select an event to build a quote.</p>
        <Button className="mt-4" asChild>
          <Link href="/dashboard/events">Back to events</Link>
        </Button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6 p-4 md:p-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-6 lg:grid-cols-5">
          <Skeleton className="h-96 lg:col-span-3" />
          <Skeleton className="h-96 lg:col-span-2" />
        </div>
      </div>
    );
  }

  if (error || !quote) {
    return (
      <div className="mx-auto max-w-lg p-8 text-center">
        <p className="text-destructive">{error ?? "Could not load quote."}</p>
        <Button className="mt-4" variant="outline" asChild>
          <Link href={`/dashboard/events?eventId=${encodeURIComponent(eventId)}`}>
            Back to event
          </Link>
        </Button>
      </div>
    );
  }

  const guestName = quote.event?.guestName ?? "Guest";
  const eventTypeLabel =
    quote.event?.eventTypeLabel ??
    (quote.event?.eventType ? formatEventType(quote.event.eventType) : quote.event?.title ?? "Event");
  const location =
    [quote.event?.venueName, quote.event?.venueAddress].filter(Boolean).join(" · ") ||
    "Location TBD";

  const backHref = `/dashboard/events?eventId=${encodeURIComponent(eventId)}`;

  return (
    <div className="relative p-4 pb-28 md:p-6 lg:pb-24">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Button variant="ghost" size="sm" className="-ml-2 mb-2" asChild>
            <Link href={backHref}>
              <ArrowLeft className="mr-1 h-4 w-4" />
              Back to event
            </Link>
          </Button>
          <h1 className="font-heading text-2xl font-semibold tracking-tight md:text-3xl">
            Quote for {guestName} — {eventTypeLabel}{" "}
            <Badge
              variant="outline"
              className={cn(
                "align-middle text-xs font-semibold",
                customerType === "b2b"
                  ? "border-blue-300 bg-blue-50 text-blue-800"
                  : "border-slate-300 bg-slate-100 text-slate-700"
              )}
            >
              {formatCustomerType(customerType)}
            </Badge>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatEventDateWithTime(
              quote.event?.eventDate ?? "",
              quote.event?.startTime,
              quote.event?.endTime
            )}{" "}
            · {location}
            {canWriteQuotes && !editingLocation ? (
              <Button
                variant="link"
                size="sm"
                className="ml-2 h-auto p-0 text-xs"
                onClick={startEditingLocation}
              >
                Edit location
              </Button>
            ) : null}
          </p>
          {editingLocation ? (
            <div className="mt-2 grid gap-2 sm:max-w-md">
              <div>
                <Label htmlFor="quote-venue-name" className="text-xs">
                  Venue name
                </Label>
                <Input
                  id="quote-venue-name"
                  value={locationNameDraft}
                  maxLength={300}
                  placeholder="e.g. Grand Hall"
                  onChange={(e) => setLocationNameDraft(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="quote-venue-address" className="text-xs">
                  Address
                </Label>
                <Input
                  id="quote-venue-address"
                  value={locationAddressDraft}
                  maxLength={300}
                  placeholder="Street, city"
                  onChange={(e) => setLocationAddressDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveLocation();
                    if (e.key === "Escape") setEditingLocation(false);
                  }}
                />
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={saveLocation}>
                  Save location
                </Button>
                <Button size="sm" variant="outline" onClick={() => setEditingLocation(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : null}
        </div>
        <div className="flex w-fit flex-col items-end gap-1.5 sm:items-end">
          {(quote.event?.status ?? builderData?.event?.status) ? (
            <Badge
              variant={eventStatusBadgeVariant(
                (quote.event?.status ?? builderData?.event?.status) as string
              )}
              className="w-fit capitalize"
            >
              {(quote.event?.status ?? builderData?.event?.status) as string}
            </Badge>
          ) : null}
          <Badge variant={statusBadgeVariant(quote.status)} className="w-fit capitalize">
            Quote: {statusLabel(quote.status)}
          </Badge>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <PackagesSection
            packages={packages}
            guestCount={cachedGuestCount}
            customerType={customerType}
            packageLineItem={packageLineItem}
            selectedPackageId={selectedPkgId}
            savingPackageId={savingPackageId}
            loading={packagesLoading}
            guestCountUpdating={isGuestCountMutating}
            menuPreviewItems={menuPreviewItems}
            onGuestCountPreview={handleGuestCountPreview}
            onGuestCountCommit={updateGuestCount}
            onAdd={addPackageToQuote}
            onPackageTierSelect={selectPackageTier}
            onEditSelections={openEditPackageSelections}
            onRemove={() => setRemovePackageConfirmOpen(true)}
            readOnly={!canWriteQuotes}
          />

          {isB2B ? (
            <div className="rounded-lg border border-dashed border-[#1B2A4A]/30 bg-[#1B2A4A]/[0.03] px-4 py-3 text-sm text-muted-foreground">
              {selectedPkgId || packageLineItem ? (
                <p>
                  <span className="font-medium text-foreground">B2B quote:</span> food is covered by
                  the package. Use <span className="font-medium text-foreground">Edit Selections</span>{" "}
                  to change dishes, then add Equipment, Delivery, or Labor below if needed.
                </p>
              ) : (
                <p>
                  <span className="font-medium text-foreground">B2B quote:</span> choose a package
                  above. Menu dishes are selected in the package modal — food sections are hidden on
                  purpose.
                </p>
              )}
            </div>
          ) : null}

          <PackageSelectionModal
            open={packageModalOpen}
            onOpenChange={setPackageModalOpen}
            mode={packageModalMode}
            pkg={modalPackage}
            menuCategories={menuCategories}
            menuItemsByCategory={menuItemsByCategory}
            existingPreferences={menuPreferences}
            confirming={packageModalConfirming}
            onConfirm={(prefs) => void handlePackageModalConfirm(prefs)}
          />

          <AlertDialog open={removePackageConfirmOpen} onOpenChange={setRemovePackageConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove package?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes the package from the quote. Menu selections stay until you add another
                  package.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={removePackageFromQuote}>Remove Package</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {visibleSectionGroups.map((group) => (
            <div key={group.groupLabel}>
              <h3 className="border-b px-2 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.groupLabel}
              </h3>
              <div className="space-y-4 pt-4">
                {group.categories.map((category) => {
                  // Belt-and-suspenders: never render food sections on B2B
                  if (isB2B && !B2B_SECTION_CATEGORIES.includes(category)) {
                    return null;
                  }

                  if (category === "delivery") {
                    return (
                      <Card key="delivery">
                        <CardHeader className="pb-2">
                          <CardTitle className="flex items-center gap-2 text-lg">
                            <Truck className="h-5 w-5" />
                            Delivery
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <Label>Distance (miles)</Label>
                              <Input
                                type="number"
                                min={0}
                                step="any"
                                value={deliveryDistance}
                                readOnly={!canWriteQuotes}
                                disabled={!canWriteQuotes}
                                onChange={(e) => setDeliveryDistance(e.target.value)}
                                placeholder="e.g. 12"
                              />
                            </div>
                            <div>
                              <Label>Rate per mile (USD)</Label>
                              <Input
                                type="number"
                                min={0}
                                step="0.01"
                                value={deliveryRate}
                                readOnly={!canWriteQuotes}
                                disabled={!canWriteQuotes}
                                onChange={(e) => setDeliveryRate(e.target.value)}
                                placeholder="e.g. 2.50"
                              />
                            </div>
                          </div>
                          <p className="text-sm text-muted-foreground">
                            Delivery total:{" "}
                            <span className="font-medium text-foreground">{formatUsd(deliveryTotal)}</span>
                          </p>
                          {canWriteQuotes ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={deliveryTotal <= 0}
                            onClick={addDeliveryLine}
                          >
                            Add delivery to quote
                          </Button>
                          ) : null}
                          {(itemsByCategory.get("delivery") ?? []).length > 0 ? (
                            <ul className="space-y-2 border-t pt-3">
                              {(itemsByCategory.get("delivery") ?? []).map((item) => (
                                <li
                                  key={item.id}
                                  className="flex items-center justify-between gap-2 text-sm"
                                >
                                  <span>{item.name}</span>
                                  <div className="flex items-center gap-2">
                                    <span className="font-medium">{formatUsd(item.unitPrice)}</span>
                                    {canWriteQuotes ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8"
                                      onClick={() => removeLineItemOptimistic(item.id)}
                                    >
                                      <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                    ) : null}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </CardContent>
                      </Card>
                    );
                  }

                  const section = menuSections.find((s) => s.category === category);
                  if (!section) return null;

                  const sectionHint =
                    customerType === "b2c" &&
                    selectedPackage &&
                    isPackageCoveredCategory(category, packageIncludedItems)
                      ? `Included in ${selectedPackage.name} · Add extras below`
                      : undefined;

                  return (
                    <QuoteSection
                      key={section.category}
                      category={section.category}
                      label={section.label}
                      borderClass={section.borderClass}
                      emptyMessage={section.emptyMessage}
                      items={itemsByCategory.get(section.category) ?? []}
                      guestCount={liveGuestCount}
                      isOpen={openSections[section.category] ?? true}
                      onOpenChange={(open) => {
                        setOpenSections((prev) => ({ ...prev, [section.category]: open }));
                        quoteAnalytics.sectionToggled({
                          eventId,
                          quoteId: quote.id,
                          category: section.category,
                          isOpen: open
                        });
                      }}
                      onAdd={(payload) => addLineItemOptimistic(section.category, payload)}
                      onUpdate={updateLineItemOptimistic}
                      onDelete={removeLineItemOptimistic}
                      customerType={customerType}
                      readOnly={!canWriteQuotes}
                      catalogItems={menuItemsByCategory[section.category]}
                      sectionHint={sectionHint}
                    />
                  );
                })}
              </div>
            </div>
          ))}

        </div>

        <div className="space-y-4 lg:col-span-2">
          {summaryPanel}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="tax-pct" className="text-xs">
                    Tax rate (%)
                  </Label>
                  <Input
                    id="tax-pct"
                    type="number"
                    min={0}
                    step="0.1"
                    value={settingsState.taxRate * 100}
                    readOnly={!canWriteQuotes}
                    disabled={!canWriteQuotes}
                    onChange={(e) => {
                      const value = parseFloat(e.target.value);
                      if (Number.isFinite(value)) updateSetting("taxRate", value / 100);
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor="deposit-pct" className="text-xs">
                    Deposit (%)
                  </Label>
                  <Input
                    id="deposit-pct"
                    type="number"
                    min={0}
                    max={100}
                    value={settingsState.depositPct * 100}
                    readOnly={!canWriteQuotes}
                    disabled={!canWriteQuotes}
                    onChange={(e) => {
                      const value = parseFloat(e.target.value);
                      if (Number.isFinite(value)) updateSetting("depositPct", value / 100);
                    }}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="pricing-model" className="text-xs">
                  Pricing model
                </Label>
                <Select
                  value={
                    settingsState.pricingModelOverride ??
                    DEFAULT_PRICING_MODEL_BY_EVENT_TYPE[
                      (quote?.event?.eventType as EventTypeValue | undefined) ?? "full_service"
                    ] ??
                    "per_head"
                  }
                  disabled={!canWriteQuotes}
                  onValueChange={(v) =>
                    updateSetting("pricingModelOverride", v as PricingModelValue)
                  }
                >
                  <SelectTrigger id="pricing-model" aria-label="Pricing model" className="bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRICING_MODEL_VALUES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {PRICING_MODEL_LABELS[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-muted-foreground">
                  {settingsState.pricingModelOverride === null
                    ? "Event type default follow ho raha hai."
                    : "Quote override set hai. Event type default se alag hai."}
                </p>
              </div>
              <div>
                <Label className="text-xs">Due date</Label>
                {canWriteQuotes ? (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="mt-1 w-full justify-start font-normal">
                        {settingsDueDate ? format(settingsDueDate, "PPP") : "Pick a date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={settingsDueDate}
                        onSelect={(date) => {
                          setSettingsDueDate(date);
                          setSettingsSaveStatus("idle");
                          setSaveFailed(false);
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {settingsDueDate ? format(settingsDueDate, "PPP") : "—"}
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="quote-notes" className="text-xs">
                  Notes to customer
                </Label>
                <Textarea
                  id="quote-notes"
                  rows={3}
                  value={settingsState.notes}
                  readOnly={!canWriteQuotes}
                  disabled={!canWriteQuotes}
                  onChange={(e) => updateSetting("notes", e.target.value)}
                  placeholder="Terms, special requests…"
                />
              </div>
              {canWriteQuotes ? (
                <Button
                  type="button"
                  onClick={() => void saveSettings()}
                  disabled={!settingsDirty || settingsSaveStatus === "saving"}
                  className="w-full"
                  variant={settingsDirty ? "default" : "outline"}
                >
                  {settingsSaveStatus === "saving" ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : settingsDirty ? (
                    <>
                      <Save className="mr-2 h-4 w-4" />
                      Save Settings
                    </>
                  ) : (
                    <>
                      <Check className="mr-2 h-4 w-4 text-green-500" />
                      Settings Saved
                    </>
                  )}
                </Button>
              ) : null}
            </CardContent>
          </Card>

          {canWriteQuotes ? (
          <div className="flex flex-col gap-2 pb-2">
            <Button type="button" variant="outline" onClick={() => void saveDraft()}>
              <FileText className="mr-2 h-4 w-4" />
              Save Draft
              <span className="ml-auto text-xs text-muted-foreground">⌘S</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={duplicateLoading}
              onClick={() => void duplicateQuote()}
            >
              {duplicateLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Copy className="mr-2 h-4 w-4" />
              )}
              Duplicate Quote
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={kitchenSheetLoading || exportBlocked}
              onClick={() => void handleGenerateKitchenSheet()}
            >
              {kitchenSheetLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Generating kitchen sheet...
                </>
              ) : (
                <>
                  <ChefHat className="mr-2 h-4 w-4" />
                  Generate Kitchen Sheet
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={laborSheetLoading || exportBlocked}
              onClick={() => void handleGenerateLaborSheet()}
            >
              {laborSheetLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Generating labor sheet...
                </>
              ) : (
                <>
                  <Users className="mr-2 h-4 w-4" />
                  Generate Labor Sheet
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={pdfLoading || exportBlocked}
              onClick={() => void handleGeneratePDF()}
            >
              {pdfLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Generating PDF...
                </>
              ) : (
                <>
                  <FileText className="mr-2 h-4 w-4" />
                  Generate PDF
                </>
              )}
            </Button>
            <Button
              type="button"
              disabled={sendLoading || exportBlocked}
              onClick={async () => {
                setSendLoading(true);
                toast.message("Sending quote — generating PDF and email…");
                try {
                  const canProceed = await ensureExportReady();
                  if (!canProceed) return;

                  await api.quotes.send(quote.id, buildExportPayload());
                  if (eventId) {
                    qc.setQueryData(queryKeys.quotes.builder(eventId), (old: typeof builderData) => {
                      if (!old?.quote) return old;
                      return {
                        ...old,
                        quote: { ...old.quote, status: "sent" as const }
                      };
                    });
                  }
                  const guestEmail = quote.event?.primaryGuest?.email ?? "guest";
                  toast.success(`Quote sent to ${guestEmail}!`);
                  quoteAnalytics.sent({
                    eventId,
                    quoteId: quote.id,
                    grandTotal: totals.grandTotal,
                    guestEmail
                  });
                  quoteAnalytics.statusChanged({
                    eventId,
                    quoteId: quote.id,
                    fromStatus: quote.status,
                    toStatus: "sent"
                  });
                } catch (err) {
                  if (isForbiddenError(err)) return;
                  const message = err instanceof Error ? err.message : "Failed to send quote.";
                  toast.error(message);
                } finally {
                  setSendLoading(false);
                }
              }}
            >
              {sendLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-2 h-4 w-4" />
              )}
              Send to Guest
            </Button>
          </div>
          ) : null}
        </div>
      </div>

      <div
        className="fixed bottom-0 left-0 right-0 z-10 flex h-8 items-center border-t bg-background/95 px-4 text-xs text-muted-foreground backdrop-blur-sm md:left-64"
        role="status"
        aria-live="polite"
      >
        {globalStatus === "idle" ? (
          <span className="flex items-center gap-1.5">
            <div className="h-1.5 w-1.5 rounded-full bg-green-500" />
            All changes saved
          </span>
        ) : null}
        {globalStatus === "saving" ? (
          <span className="flex items-center gap-1.5">
            <Loader2 className="h-3 w-3 animate-spin" />
            {pendingQuoteOpsCount > 0
              ? `Saving ${pendingQuoteOpsCount} change${pendingQuoteOpsCount === 1 ? "" : "s"}…`
              : "Saving…"}
          </span>
        ) : null}
        {globalStatus === "unsaved" ? (
          <span className="flex items-center gap-2">
            <div className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            {settingsDirty ? "Settings not saved" : "Unsaved changes"}
            {canWriteQuotes ? (
              <button
                type="button"
                onClick={() => void retryLastSave()}
                className="text-amber-700 underline hover:text-amber-900"
              >
                Save now
              </button>
            ) : null}
          </span>
        ) : null}
        {globalStatus === "error" ? (
          <span className="flex items-center gap-2">
            <div className="h-1.5 w-1.5 rounded-full bg-red-500" />
            {lineItemsSaveFailed
              ? `Couldn't save ${pendingQuoteOpsCount} change${pendingQuoteOpsCount === 1 ? "" : "s"}`
              : "Save failed"}
            {canWriteQuotes ? (
              <button
                type="button"
                onClick={() => void retryLastSave()}
                className="text-red-700 underline hover:text-red-900"
              >
                Retry
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export default function QuotesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <Skeleton className="mb-4 h-10 w-72" />
          <Skeleton className="h-96 w-full" />
        </div>
      }
    >
      <QuoteBuilderPage />
    </Suspense>
  );
}
