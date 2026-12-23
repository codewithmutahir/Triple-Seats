"use client";

import { Info } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const SEEN_KEY = "quote_consumption_tip_seen_v1";
const TIP_TITLE = "Consumption not set";
const TIP_TEXT =
  "This item is priced per head × guest count. Add its consumption table in Settings > Menu to calculate tray quantities and per-person pricing automatically.";

/**
 * (i) icon for per-head items without a consumption table.
 * The tip opens by itself the first time it appears (remembered in localStorage),
 * and is always available on hover/focus/click after that.
 */
export function ConsumptionTip() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(SEEN_KEY)) return;
      window.localStorage.setItem(SEEN_KEY, "1");
      setOpen(true);
    } catch {
      // Storage blocked: skip the auto-open, the icon still works.
    }
  }, []);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-amber-700"
          aria-label="Consumption not set"
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
        >
          <Info className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        sideOffset={10}
        className="relative w-72 rounded-2xl border-amber-200 bg-white p-4 text-sm shadow-xl"
      >
        <p className="mb-1 font-semibold text-amber-800">{TIP_TITLE}</p>
        <p className="text-xs leading-relaxed text-slate-600">{TIP_TEXT}</p>
        {/* Speech-bubble tail pointing at the info icon */}
        <span
          aria-hidden="true"
          className="absolute -bottom-[7px] left-1/2 h-3.5 w-3.5 -translate-x-1/2 rotate-45 border-b border-r border-amber-200 bg-white"
        />
      </PopoverContent>
    </Popover>
  );
}
