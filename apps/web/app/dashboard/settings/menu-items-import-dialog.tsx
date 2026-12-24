"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, XCircle } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useBulkImportMenuItemsMutation } from "@/hooks/use-settings-queries";
import type { MenuCategory } from "@/lib/menu-categories";
import {
  buildCsv,
  buildImportPreview,
  downloadCsv,
  MAX_IMPORT_CHARS,
  MAX_IMPORT_ROWS,
  type CatalogItemLike,
  type ImportPreview
} from "@/lib/menu-items-csv";
import { cn } from "@/lib/utils";
import type { SettingsMenuItemsByCategory } from "@/lib/settings-types";

const COLUMN_CHECKS = [
  { key: "category", label: "Category", required: true },
  { key: "name", label: "Item Name", required: true },
  { key: "price", label: "Default Price", required: false },
  { key: "unit", label: "Unit Type", required: false }
] as const;

const TEMPLATE_ROWS = [["Appetizers", "Chicken Tikka", "4.50", "per_head"]];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: MenuCategory[];
  itemsByCategory: SettingsMenuItemsByCategory;
};

export function MenuItemsImportDialog({ open, onOpenChange, categories, itemsByCategory }: Props) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const importMutation = useBulkImportMenuItemsMutation();

  const existingItems = useMemo<CatalogItemLike[]>(
    () => Object.values(itemsByCategory).flatMap((list) => list ?? []),
    [itemsByCategory]
  );

  function reset() {
    setFileName(null);
    setPreview(null);
  }

  function handleOpenChange(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) {
      toast.error("Please choose a .csv file");
      return;
    }
    if (file.size > MAX_IMPORT_CHARS) {
      toast.error("File is too large. Max 1 MB.");
      return;
    }
    try {
      const text = await file.text();
      setFileName(file.name);
      setPreview(buildImportPreview(text, categories, existingItems));
    } catch {
      toast.error("Could not read this file");
    }
  }

  function handleTemplate() {
    downloadCsv("menu-items-template.csv", buildCsv(TEMPLATE_ROWS));
  }

  const readyCount = preview?.counts.ready ?? 0;
  const errorCount = preview?.counts.error ?? 0;
  const blocked =
    !preview ||
    Boolean(preview.fatal) ||
    preview.missingColumns.length > 0 ||
    errorCount > 0 ||
    readyCount === 0;

  function handleImport() {
    if (!preview || blocked) return;
    const rows = preview.rows.flatMap((r) => (r.payload ? [r.payload] : []));
    // Optimistic: dialog closes now, the list updates from the hook's cache write.
    importMutation.mutate(rows);
    handleOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>Import menu items (CSV)</DialogTitle>
          <DialogDescription>
            Upload a CSV in the same format as Export. The file is checked before anything is saved.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor="menu-items-csv-file" className="sr-only">
              Choose CSV file
            </Label>
            <Input
              id="menu-items-csv-file"
              type="file"
              accept=".csv,text/csv"
              onChange={handleFile}
              className="max-w-xs cursor-pointer"
            />
            <Button type="button" variant="outline" size="sm" onClick={handleTemplate}>
              <Download className="mr-1 h-4 w-4" />
              Template
            </Button>
          </div>

          <ul className="grid gap-2 sm:grid-cols-2" aria-label="Column check">
            {COLUMN_CHECKS.map((col) => {
              const found = preview ? preview.columns[col.key] : null;
              const isMissing = found === false && col.required;
              return (
                <li
                  key={col.key}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm",
                    isMissing && "border-destructive/50 bg-destructive/5"
                  )}
                >
                  <span className="font-medium">
                    {col.label}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      {col.required ? "(required)" : "(optional)"}
                    </span>
                  </span>
                  {found === null ? (
                    <span className="text-xs text-muted-foreground">Not checked</span>
                  ) : found ? (
                    <span className="flex items-center gap-1 text-xs text-emerald-600">
                      <CheckCircle2 className="h-4 w-4" /> Found
                    </span>
                  ) : isMissing ? (
                    <span className="flex items-center gap-1 text-xs text-destructive">
                      <XCircle className="h-4 w-4" /> Missing
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Not in file · default used
                    </span>
                  )}
                </li>
              );
            })}
          </ul>

          {!preview ? (
            <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
              <FileSpreadsheet className="mx-auto mb-2 h-6 w-6" />
              Choose a .csv file to see a preview. Max {MAX_IMPORT_ROWS} rows.
            </p>
          ) : (
            <div className="space-y-3">
              <p className="truncate text-sm text-muted-foreground">{fileName}</p>

              {preview.fatal || preview.missingColumns.length > 0 ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm text-destructive"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    {preview.fatal ??
                      `Missing required column${preview.missingColumns.length > 1 ? "s" : ""}: ${preview.missingColumns.join(", ")}`}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge variant="default">{readyCount} ready</Badge>
                  <Badge variant="secondary">{preview.counts.skip} already exist (skipped)</Badge>
                  {errorCount > 0 ? (
                    <Badge variant="outline" className="border-destructive text-destructive">
                      {errorCount} with errors
                    </Badge>
                  ) : null}
                </div>
              )}

              {preview.rows.length > 0 ? (
                <div className="max-h-[40vh] overflow-auto rounded-md border">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Line</th>
                        <th className="px-3 py-2 font-medium">Category</th>
                        <th className="px-3 py-2 font-medium">Item Name</th>
                        <th className="px-3 py-2 font-medium">Price</th>
                        <th className="px-3 py-2 font-medium">Unit</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((row) => (
                        <tr key={row.line} className="border-t align-top">
                          <td className="px-3 py-2 text-muted-foreground">{row.line}</td>
                          <td className="px-3 py-2">{row.category || <Empty />}</td>
                          <td className="px-3 py-2">{row.name || <Empty />}</td>
                          <td className="px-3 py-2">{row.price || "—"}</td>
                          <td className="px-3 py-2">{row.unit || "per_head"}</td>
                          <td className="px-3 py-2">
                            {row.status === "ready" ? (
                              <span className="flex items-center gap-1 text-emerald-600">
                                <CheckCircle2 className="h-4 w-4" /> Ready
                              </span>
                            ) : row.status === "skip" ? (
                              <span className="text-muted-foreground">Already exists · skip</span>
                            ) : (
                              <span className="space-y-1">
                                <span className="flex items-center gap-1 text-destructive">
                                  <XCircle className="h-4 w-4" /> Error
                                </span>
                                {row.issues.map((msg) => (
                                  <span key={msg} className="block text-xs text-destructive">
                                    {msg}
                                  </span>
                                ))}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {preview && errorCount > 0
              ? `Fix ${errorCount} row${errorCount > 1 ? "s" : ""} in your file and upload again.`
              : preview && !blocked
                ? "Duplicates already in your menu are skipped."
                : ""}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleImport} disabled={blocked}>
              Import {readyCount} item{readyCount !== 1 ? "s" : ""}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Empty() {
  return <span className="text-destructive">missing</span>;
}
