"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePermissions } from "@/hooks/use-permissions";
import {
  useConsumptionIncrementsQuery,
  useUpdateConsumptionIncrementsMutation
} from "@/hooks/use-consumption-settings";
import { useMenuCategoriesQuery } from "@/hooks/use-menu-categories";
import {
  useSettingsMenuItemsQuery,
  useUpdateMenuItemMutation
} from "@/hooks/use-settings-queries";
import { DEFAULT_INCREMENT_CHART, type IncrementChart } from "@/lib/consumption-bands";
import type { SettingsMenuItem } from "@/lib/settings-types";

const BANDS = [
  { key: "200", label: "200-250" },
  { key: "251", label: "251-300" },
  { key: "301", label: "301-350" },
  { key: "351", label: "351-400" },
  { key: "401", label: "401-450" },
  { key: "451", label: "451-500" }
] as const;

const PERCENT_MIN = 100;
const PERCENT_MAX = 300;

// ---------- Increment chart ----------

function IncrementChartEditor({ canWrite }: { canWrite: boolean }) {
  const { data: saved } = useConsumptionIncrementsQuery();
  const save = useUpdateConsumptionIncrementsMutation();
  const [draft, setDraft] = useState({
    one: String(DEFAULT_INCREMENT_CHART.one),
    two: String(DEFAULT_INCREMENT_CHART.two),
    threePlus: String(DEFAULT_INCREMENT_CHART.threePlus)
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!saved) return;
    setDraft({ one: String(saved.one), two: String(saved.two), threePlus: String(saved.threePlus) });
  }, [saved]);

  function handleSave() {
    const next = {
      one: Number(draft.one),
      two: Number(draft.two),
      threePlus: Number(draft.threePlus)
    };
    const valid = (n: number) => Number.isInteger(n) && n >= PERCENT_MIN && n <= PERCENT_MAX;
    if (!valid(next.one) || !valid(next.two) || !valid(next.threePlus)) {
      setError(`Each percentage must be a whole number between ${PERCENT_MIN} and ${PERCENT_MAX}.`);
      return;
    }
    setError(null);
    save.mutate(next as IncrementChart);
  }

  const fields: { key: keyof IncrementChart; label: string }[] = [
    { key: "one", label: "1 item in category" },
    { key: "two", label: "2 items in category" },
    { key: "threePlus", label: "3 or more items" }
  ];

  return (
    <section aria-labelledby="increment-chart-title" className="space-y-4 rounded-lg border bg-background p-4">
      <div>
        <h3 id="increment-chart-title" className="text-sm font-semibold">
          Increment chart
        </h3>
        <p className="text-xs text-muted-foreground">
          When a category has more items selected, each item is prepared a little more per tray. The
          percentage below is applied to the base tray quantity. Customers see per-person prices only.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {fields.map((f) => (
          <div key={f.key} className="space-y-2">
            <Label htmlFor={`increment-${f.key}`}>{f.label}</Label>
            <div className="relative">
              <Input
                id={`increment-${f.key}`}
                type="number"
                inputMode="numeric"
                min={PERCENT_MIN}
                max={PERCENT_MAX}
                step={1}
                disabled={!canWrite}
                value={draft[f.key]}
                onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                className="pr-8"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                %
              </span>
            </div>
          </div>
        ))}
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {canWrite ? (
        <div className="flex justify-end">
          <Button type="button" onClick={handleSave} disabled={save.isPending}>
            {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save chart
          </Button>
        </div>
      ) : null}
    </section>
  );
}

// ---------- Consumption table ----------

function bandDraftFrom(item: SettingsMenuItem): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of BANDS) {
    const v = item.consumptionBands?.[b.key];
    out[b.key] = typeof v === "number" ? String(v) : "";
  }
  return out;
}

function ConsumptionRow({
  item,
  canWrite,
  onSave
}: {
  item: SettingsMenuItem;
  canWrite: boolean;
  onSave: (item: SettingsMenuItem, bands: Record<string, number> | null) => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() => bandDraftFrom(item));

  useEffect(() => {
    setDraft(bandDraftFrom(item));
  }, [item]);

  function commit() {
    const next: Record<string, number> = {};
    for (const b of BANDS) {
      const n = parseFloat(draft[b.key] ?? "");
      if (Number.isFinite(n) && n > 0) next[b.key] = n;
    }
    const payload = Object.keys(next).length > 0 ? next : null;
    const before = item.consumptionBands ?? null;
    if (JSON.stringify(before) === JSON.stringify(payload)) return;
    onSave(item, payload);
  }

  const isSet = Boolean(item.consumptionBands);

  return (
    <tr className="border-t">
      <td className="py-2 pr-3 text-sm font-medium">
        <div className="flex items-center gap-2">
          {item.name}
          <Badge variant={isSet ? "secondary" : "outline"} className="text-[10px] font-normal">
            {isSet ? "Set" : "Not set"}
          </Badge>
        </div>
      </td>
      <td className="py-2 pr-3 text-right text-sm tabular-nums text-muted-foreground">
        {item.defaultPrice != null ? item.defaultPrice.toFixed(2) : "—"}
      </td>
      {BANDS.map((b) => (
        <td key={b.key} className="px-1 py-2">
          <Input
            aria-label={`${item.name} tray qty ${b.label}`}
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            disabled={!canWrite}
            value={draft[b.key] ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, [b.key]: e.target.value }))}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            className="h-8 w-[72px] px-2 text-right text-sm tabular-nums"
          />
        </td>
      ))}
    </tr>
  );
}

function ConsumptionTableEditor({ canWrite }: { canWrite: boolean }) {
  const { data: itemsByCategory = {}, isLoading } = useSettingsMenuItemsQuery();
  const { data: categories = [] } = useMenuCategoriesQuery();
  const update = useUpdateMenuItemMutation();

  function handleSave(item: SettingsMenuItem, bands: Record<string, number> | null) {
    update.mutate({
      id: item.id,
      body: {
        name: item.name,
        defaultPrice: item.defaultPrice,
        defaultUnit: item.defaultUnit,
        category: item.category,
        consumptionBands: bands
      }
    });
  }

  if (isLoading && categories.length === 0) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const withItems = categories.filter((c) => (itemsByCategory[c.slug] ?? []).length > 0);

  return (
    <section aria-labelledby="consumption-table-title" className="space-y-4">
      <div>
        <h3 id="consumption-table-title" className="text-sm font-semibold">
          Consumption table
        </h3>
        <p className="text-xs text-muted-foreground">
          Trays needed per guest band for each item (base quantity before the increment chart). Enter
          values and leave the field to save. Items without values are priced per head.
        </p>
      </div>

      {withItems.length === 0 ? (
        <p className="text-sm text-muted-foreground">No menu items yet. Add items in the Menu tab.</p>
      ) : null}

      {withItems.map((c) => (
        <div key={c.slug} className="overflow-x-auto rounded-lg border bg-background">
          <div className="border-b px-4 py-2 text-sm font-semibold">{c.label}</div>
          <table className="w-full min-w-[720px] text-left">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="px-4 py-2 font-medium">Item</th>
                <th className="py-2 pr-3 text-right font-medium">Catalog price</th>
                {BANDS.map((b) => (
                  <th key={b.key} className="px-1 py-2 text-center font-medium">
                    {b.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="px-4">
              {(itemsByCategory[c.slug] ?? []).map((item) => (
                <ConsumptionRow
                  key={item.id}
                  item={item}
                  canWrite={canWrite}
                  onSave={handleSave}
                />
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}

// ---------- Page section ----------

export function PerHeadSection() {
  const { can } = usePermissions();
  const canWrite = can("settings:write");

  return (
    <div className="space-y-8">
      <IncrementChartEditor canWrite={canWrite} />
      <ConsumptionTableEditor canWrite={canWrite} />
    </div>
  );
}
