import type { MenuCategory } from "@/lib/menu-categories";

/** Column headers used by both export and import. Export output can be re-imported as-is. */
export const CSV_HEADERS = ["Category", "Item Name", "Default Price", "Unit Type"] as const;

export const MENU_ITEM_NAME_MAX = 120;
export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_CHARS = 1024 * 1024;

export const QUOTE_UNITS = ["per_head", "by_tray", "flat", "per_piece", "tiered_per_head"] as const;
export type CsvUnit = (typeof QUOTE_UNITS)[number];

type Field = "category" | "name" | "price" | "unit";

const FIELD_LABEL: Record<Field, string> = {
  category: "Category",
  name: "Item Name",
  price: "Default Price",
  unit: "Unit Type"
};

const FIELD_ALIASES: Record<Field, string[]> = {
  category: ["category"],
  name: ["itemname", "name", "item"],
  price: ["defaultprice", "price"],
  unit: ["unittype", "unit", "defaultunit"]
};

/** Keys are letters-only, lowercase: "Per Head", "per_head", "PER-HEAD" all map to per_head. */
const UNIT_ALIASES: Record<string, CsvUnit> = {
  perhead: "per_head",
  bytray: "by_tray",
  flat: "flat",
  flatrate: "flat",
  perpiece: "per_piece",
  tieredperhead: "tiered_per_head"
};

export const REQUIRED_FIELDS: Field[] = ["category", "name"];
export const OPTIONAL_FIELDS: Field[] = ["price", "unit"];

export type ImportRowStatus = "ready" | "skip" | "error";

export type MenuItemImportPayload = {
  category: string;
  name: string;
  defaultPrice: number | null;
  defaultUnit: CsvUnit;
};

export type ImportPreviewRow = {
  /** 1-based line number in the file (header is line 1). */
  line: number;
  category: string;
  name: string;
  price: string;
  unit: string;
  status: ImportRowStatus;
  issues: string[];
  /** Only set for "ready" rows. */
  payload: MenuItemImportPayload | null;
};

export type ImportPreview = {
  /** Set when the whole file cannot be used (empty, too big, too many rows, ...). */
  fatal: string | null;
  /** Which of the 4 known columns were found in the header. */
  columns: Record<Field, boolean>;
  /** Labels of required columns that are missing. Blocks row validation. */
  missingColumns: string[];
  rows: ImportPreviewRow[];
  counts: Record<ImportRowStatus, number>;
};

/** Minimal shape of a catalog item, used for export and duplicate detection. */
export type CatalogItemLike = {
  category: string;
  name: string;
  defaultPrice: number | null;
  defaultUnit: string;
};

/**
 * RFC-4180-ish parser: quoted fields, "" escapes, CRLF/LF, optional BOM.
 * Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function escapeCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** CSV text with BOM (so Excel shows UTF-8 names correctly) and CRLF line endings. */
export function buildCsv(rows: string[][]): string {
  const lines = [CSV_HEADERS as readonly string[], ...rows].map((r) => r.map(escapeCell).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Cells starting with these can run as formulas in Excel/Sheets (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;
/** Our own guard prefix: "'=SUM(...)" in the file means the cell text is "=SUM(...)". */
const GUARDED_FORMULA = /^'[=+\-@\t\r]/;
/** ASCII control chars (incl. NUL, tab, CR, LF) are never valid in a menu item name. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Export side: neutralize formula-like cells with a leading apostrophe. */
export function neutralizeFormula(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/** Import side: undo our apostrophe guard so export → import round-trips exactly. */
export function restoreFormulaGuard(value: string): string {
  return GUARDED_FORMULA.test(value) ? value.slice(1) : value;
}

export function hasControlChars(value: string): boolean {
  return CONTROL_CHARS.test(value);
}

/** Export format = import format. Category is written as its label (human friendly). */
export function buildMenuItemsExportRows(
  itemsByCategory: Record<string, CatalogItemLike[] | undefined>,
  categories: MenuCategory[]
): string[][] {
  const ordered = [...categories].sort((a, b) => a.sortOrder - b.sortOrder);
  const rows: string[][] = [];
  for (const cat of ordered) {
    for (const item of itemsByCategory[cat.slug] ?? []) {
      rows.push([
        neutralizeFormula(cat.label),
        neutralizeFormula(item.name),
        item.defaultPrice === null ? "" : item.defaultPrice.toFixed(2),
        item.defaultUnit
      ]);
    }
  }
  return rows;
}

function mapHeaders(header: string[]): Record<Field, number> {
  const normalized = header.map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  const find = (field: Field) => {
    for (const alias of FIELD_ALIASES[field]) {
      const idx = normalized.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  };
  return { category: find("category"), name: find("name"), price: find("price"), unit: find("unit") };
}

function itemKey(category: string, name: string): string {
  return `${category}::${name.trim().toLowerCase()}`;
}

function emptyCounts(): Record<ImportRowStatus, number> {
  return { ready: 0, skip: 0, error: 0 };
}

/**
 * Validate a CSV file against the caterer's categories and existing catalog.
 * - Header missing a required column → fatal-ish: rows are not validated.
 * - Row with any issue → "error" (blocks import until the file is fixed).
 * - Item already in catalog → "skip" (not imported, not an error).
 */
export function buildImportPreview(
  text: string,
  categories: MenuCategory[],
  existingItems: CatalogItemLike[]
): ImportPreview {
  const base = {
    columns: { category: false, name: false, price: false, unit: false } as Record<Field, boolean>,
    rows: [] as ImportPreviewRow[],
    counts: emptyCounts()
  };

  if (text.length > MAX_IMPORT_CHARS) {
    return { ...base, fatal: "File is too large. Max 1 MB.", missingColumns: [] };
  }

  const table = parseCsv(text);
  if (table.length === 0) {
    return { ...base, fatal: "File is empty.", missingColumns: [] };
  }

  const idx = mapHeaders(table[0]);
  base.columns = {
    category: idx.category !== -1,
    name: idx.name !== -1,
    price: idx.price !== -1,
    unit: idx.unit !== -1
  };

  const missingColumns = REQUIRED_FIELDS.filter((f) => idx[f] === -1).map((f) => FIELD_LABEL[f]);
  if (missingColumns.length > 0) {
    return { ...base, fatal: null, missingColumns };
  }

  const dataRows = table.slice(1);
  if (dataRows.length === 0) {
    return { ...base, fatal: "No item rows found below the header.", missingColumns: [] };
  }
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      ...base,
      fatal: `Too many rows (${dataRows.length}). Max ${MAX_IMPORT_ROWS} per import.`,
      missingColumns: []
    };
  }

  const slugByKey = new Map<string, string>();
  for (const c of categories) {
    slugByKey.set(c.label.trim().toLowerCase(), c.slug);
    slugByKey.set(c.slug.toLowerCase(), c.slug);
  }
  const existingKeys = new Set(existingItems.map((i) => itemKey(i.category, i.name)));
  const firstLineByKey = new Map<string, number>();
  const counts = emptyCounts();

  const rows = dataRows.map((cells, i): ImportPreviewRow => {
    const line = i + 2;
    const read = (col: number) => (col === -1 ? "" : (cells[col] ?? "").trim());
    const category = restoreFormulaGuard(read(idx.category));
    const name = restoreFormulaGuard(read(idx.name));
    const priceRaw = read(idx.price);
    const unitRaw = read(idx.unit);
    const issues: string[] = [];

    let categorySlug: string | null = null;
    if (!category) {
      issues.push("Category is required");
    } else {
      categorySlug = slugByKey.get(category.toLowerCase()) ?? null;
      if (!categorySlug) issues.push(`Unknown category "${category}"`);
    }

    if (!name) {
      issues.push("Item Name is required");
    } else if (name.length > MENU_ITEM_NAME_MAX) {
      issues.push(`Item Name is longer than ${MENU_ITEM_NAME_MAX} characters`);
    } else if (hasControlChars(name) || hasControlChars(category)) {
      issues.push("Item Name has invalid characters");
    }

    let price: number | null = null;
    if (priceRaw) {
      const n = Number(priceRaw.replace(/^\$/, "").replace(/,/g, ""));
      if (Number.isFinite(n) && n >= 0) price = n;
      else issues.push("Default Price must be a number, 0 or more");
    }

    let unit: CsvUnit | null = "per_head";
    if (unitRaw) {
      unit = UNIT_ALIASES[unitRaw.toLowerCase().replace(/[^a-z]/g, "")] ?? null;
      if (!unit) issues.push("Unit Type must be Per Head, By Tray or Flat Rate");
    }

    let status: ImportRowStatus = "ready";
    if (issues.length === 0 && categorySlug) {
      const key = itemKey(categorySlug, name);
      const firstLine = firstLineByKey.get(key);
      if (firstLine !== undefined) {
        issues.push(`Same item as line ${firstLine} in this file`);
      } else {
        firstLineByKey.set(key, line);
        if (existingKeys.has(key)) status = "skip";
      }
    }
    if (issues.length > 0) status = "error";
    counts[status] += 1;

    const payload: MenuItemImportPayload | null =
      status === "ready" && categorySlug && unit
        ? { category: categorySlug, name, defaultPrice: price, defaultUnit: unit }
        : null;

    return {
      line,
      category,
      name,
      price: priceRaw,
      unit: unitRaw,
      status,
      issues,
      payload
    };
  });

  return { ...base, fatal: null, missingColumns: [], rows, counts };
}

/** Client-side download of a CSV string. Browser only. */
export function downloadCsv(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
