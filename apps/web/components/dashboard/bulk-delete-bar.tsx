"use client";

import { Trash2, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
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

type BulkDeleteBarProps = {
  selectedCount: number;
  itemLabel: string;
  onConfirm: () => void;
  onClear: () => void;
};

/** Shows when rows are selected. Delete is optimistic, so the button is never disabled. */
export function BulkDeleteBar({ selectedCount, itemLabel, onConfirm, onClear }: BulkDeleteBarProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  if (selectedCount === 0) return null;

  const plural = selectedCount === 1 ? itemLabel : `${itemLabel}s`;

  return (
    <>
      <div
        role="region"
        aria-label="Bulk actions"
        className="flex flex-col gap-2 border-b bg-[#1B2A4A]/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <p className="text-sm font-medium text-[#1B2A4A]">
          {selectedCount} {plural} selected
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            <X className="mr-1 h-4 w-4" aria-hidden />
            Clear
          </Button>
          <Button type="button" variant="destructive" size="sm" onClick={() => setConfirmOpen(true)}>
            <Trash2 className="mr-1 h-4 w-4" aria-hidden />
            Delete selected
          </Button>
        </div>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {selectedCount} {plural}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. Quotes, payments and menu preferences linked to these{" "}
              {plural} will also be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-500 text-white hover:bg-red-500/90"
              onClick={() => {
                setConfirmOpen(false);
                onConfirm();
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
