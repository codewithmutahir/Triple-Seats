import { Prisma, prisma } from "@tripeseats/database";
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { parseItemCategory, parseQuoteUnit } from "../lib/quote-serialize";
import { ensureDefaultItemsForCategory } from "../lib/seed-menu-items";
import { getAuthorizedSession, getSessionWithAnyPermission } from "../lib/authorized-session";
import { handleRouteError } from "../lib/route-errors";
import { timer } from "../lib/perf";
import { parseConsumptionBands } from "../lib/consumption-bands";
import { categoryExistsForCaterer } from "../lib/menu-categories";

const router = Router();

function paramId(req: Request, key = "id"): string {
  const raw = req.params[key];
  return Array.isArray(raw) ? raw[0]! : String(raw);
}


function serializeMenuItem(item: {
  id: string;
  catererId: string;
  category: string;
  name: string;
  defaultPrice: number | null;
  defaultUnit: string;
  usageCount: number;
  isDefault: boolean;
  consumptionBands?: unknown;
}) {
  return {
    consumptionBands: parseConsumptionBands(item.consumptionBands),
    id: item.id,
    catererId: item.catererId,
    category: item.category,
    name: item.name,
    defaultPrice: item.defaultPrice,
    defaultUnit: item.defaultUnit,
    usageCount: item.usageCount,
    isDefault: item.isDefault
  };
}

router.get("/all", async (req: Request, res: Response) => {
  try {
    const perf = timer("menu-items:all");

    const { caterer } = await getAuthorizedSession(req, "settings:read");
    perf.step("session");

    const items = await prisma.menuItem.findMany({
      where: { catererId: caterer.id },
      orderBy: [{ usageCount: "desc" }, { name: "asc" }],
      select: {
        id: true,
        catererId: true,
        category: true,
        name: true,
        defaultPrice: true,
        defaultUnit: true,
        usageCount: true,
        isDefault: true,
        consumptionBands: true
      }
    });
    perf.step("db:items");

    const grouped = items.reduce(
      (acc, item) => {
        const key = item.category;
        if (!acc[key]) acc[key] = [];
        acc[key].push(serializeMenuItem(item));
        return acc;
      },
      {} as Record<string, ReturnType<typeof serializeMenuItem>[]>
    );

    perf.end();
    return res.json(grouped);
  } catch (e) {
    return handleRouteError(res, e, "Menu items");
  }
});

router.get("/", async (req: Request, res: Response) => {
  try {
    const category = parseItemCategory(req.query.category);
    if (!category) {
      return res.status(400).json({ error: "Valid category query param is required." });
    }

    const perf = timer(`menu-items:${category}`);

    const { caterer } = await getSessionWithAnyPermission(req, ["quotes:read", "settings:read"]);
    perf.step("session");

    await ensureDefaultItemsForCategory(caterer.id, category);

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    const items = await prisma.menuItem.findMany({
      where: {
        catererId: caterer.id,
        category,
        ...(q
          ? { name: { contains: q, mode: "insensitive" as const } }
          : {})
      },
      orderBy: [{ usageCount: "desc" }, { name: "asc" }],
      take: q ? 12 : undefined
    });
    perf.step("db:items");

    perf.end();
    return res.json({ items: items.map(serializeMenuItem) });
  } catch (e) {
    return handleRouteError(res, e, "Menu items");
  }
});

router.post("/", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getAuthorizedSession(req, "settings:write");
    const body = req.body as {
      category?: string;
      name?: string;
      defaultPrice?: number;
      defaultUnit?: string;
    };

    const category = parseItemCategory(body.category);
    if (!category || !(await categoryExistsForCaterer(caterer.id, category))) {
      return res.status(400).json({ error: "Invalid category." });
    }
    if (!body.name?.trim()) {
      return res.status(400).json({ error: "name is required." });
    }

    const defaultUnit = body.defaultUnit ? parseQuoteUnit(body.defaultUnit) : "per_head";
    if (!defaultUnit) {
      return res.status(400).json({ error: "Invalid defaultUnit." });
    }

    const defaultPrice =
      typeof body.defaultPrice === "number" && Number.isFinite(body.defaultPrice)
        ? Math.max(0, body.defaultPrice)
        : null;

    const item = await prisma.menuItem.create({
      data: {
        catererId: caterer.id,
        category,
        name: body.name.trim(),
        defaultPrice,
        defaultUnit,
        isDefault: false
      }
    });

    return res.status(201).json({ item: serializeMenuItem(item) });
  } catch (e) {
    return handleRouteError(res, e, "Menu items");
  }
});

const BULK_MAX_ITEMS = 500;
const bulkItemSchema = z.object({
  category: z.string().min(1).max(40),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), "Name has invalid characters"),
  defaultPrice: z.number().finite().nonnegative().nullable(),
  defaultUnit: z.enum(["per_head", "by_tray", "flat", "per_piece", "tiered_per_head"])
});
const bulkBodySchema = z.object({
  items: z.array(bulkItemSchema).min(1).max(BULK_MAX_ITEMS)
});

/**
 * POST /api/menu-items/bulk — CSV import. Existing items (same category + name, any case) are skipped,
 * not updated. Every category must belong to this caterer.
 */
router.post("/bulk", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getAuthorizedSession(req, "settings:write");

    const parsed = bulkBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: `Invalid import data. Max ${BULK_MAX_ITEMS} rows.` });
    }
    const { items } = parsed.data;

    const seen = new Set<string>();
    for (const item of items) {
      const key = `${item.category}::${item.name.toLowerCase()}`;
      if (seen.has(key)) {
        return res.status(400).json({ error: `Duplicate row in import: ${item.name}` });
      }
      seen.add(key);
    }

    const categorySlugs = [...new Set(items.map((i) => i.category))];
    const checks = await Promise.all(
      categorySlugs.map(async (slug) => ({
        slug,
        ok: await categoryExistsForCaterer(caterer.id, slug)
      }))
    );
    const unknown = checks.find((c) => !c.ok);
    if (unknown) {
      return res.status(400).json({ error: `Invalid category: ${unknown.slug}` });
    }

    const existing = await prisma.menuItem.findMany({
      where: { catererId: caterer.id, category: { in: categorySlugs } },
      select: { category: true, name: true }
    });
    const existingKeys = new Set(
      existing.map((e) => `${e.category}::${e.name.toLowerCase()}`)
    );
    const toCreate = items.filter(
      (i) => !existingKeys.has(`${i.category}::${i.name.toLowerCase()}`)
    );

    const result =
      toCreate.length > 0
        ? await prisma.menuItem.createMany({
            data: toCreate.map((i) => ({
              catererId: caterer.id,
              category: i.category,
              name: i.name,
              defaultPrice: i.defaultPrice,
              defaultUnit: i.defaultUnit,
              isDefault: false
            })),
            skipDuplicates: true
          })
        : { count: 0 };

    return res.status(201).json({
      created: result.count,
      skipped: items.length - result.count
    });
  } catch (e) {
    return handleRouteError(res, e, "Menu items");
  }
});

router.patch("/:id/increment", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getAuthorizedSession(req, "quotes:write");
    const id = paramId(req);

    const existing = await prisma.menuItem.findFirst({
      where: { id, catererId: caterer.id }
    });
    if (!existing) {
      return res.status(404).json({ error: "Menu item not found." });
    }

    const item = await prisma.menuItem.update({
      where: { id },
      data: { usageCount: { increment: 1 } }
    });

    return res.json({ item: serializeMenuItem(item) });
  } catch (e) {
    return handleRouteError(res, e, "Menu items");
  }
});

router.put("/:id", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getAuthorizedSession(req, "settings:write");
    const id = paramId(req);

    const body = req.body as {
      name?: string;
      defaultPrice?: number | null;
      defaultUnit?: string;
      category?: string;
      consumptionBands?: unknown;
    };

    const existing = await prisma.menuItem.findFirst({
      where: { id, catererId: caterer.id }
    });
    if (!existing) {
      return res.status(404).json({ error: "Menu item not found." });
    }

    const updateData: {
      name?: string;
      defaultPrice?: number | null;
      defaultUnit?: "per_head" | "by_tray" | "flat" | "per_piece" | "tiered_per_head";
      consumptionBands?: Prisma.InputJsonValue | typeof Prisma.DbNull;
    } = {};

    if (body.consumptionBands !== undefined) {
      if (body.consumptionBands === null) {
        updateData.consumptionBands = Prisma.DbNull;
      } else {
        const parsed = parseConsumptionBands(body.consumptionBands);
        if (!parsed) {
          return res
            .status(400)
            .json({ error: "consumptionBands needs positive quantities for 200-500 guest bands." });
        }
        updateData.consumptionBands = parsed;
      }
    }

    if (body.name !== undefined) {
      const name = body.name?.trim();
      if (!name) {
        return res.status(400).json({ error: "Name cannot be empty." });
      }
      const duplicate = await prisma.menuItem.findFirst({
        where: {
          catererId: caterer.id,
          category: existing.category,
          name: { equals: name, mode: "insensitive" },
          id: { not: id }
        }
      });
      if (duplicate) {
        return res.status(409).json({ error: "An item with this name already exists in this category." });
      }
      updateData.name = name;
    }

    if (body.defaultPrice !== undefined) {
      updateData.defaultPrice =
        body.defaultPrice !== null && Number.isFinite(body.defaultPrice)
          ? Math.max(0, body.defaultPrice)
          : null;
    }

    if (body.defaultUnit !== undefined) {
      const unit = parseQuoteUnit(body.defaultUnit);
      if (!unit) {
        return res.status(400).json({ error: "Invalid defaultUnit." });
      }
      updateData.defaultUnit = unit;
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ error: "No valid fields to update." });
    }

    const item = await prisma.menuItem.update({
      where: { id },
      data: updateData
    });

    return res.json({ item: serializeMenuItem(item) });
  } catch (e) {
    return handleRouteError(res, e, "Menu items");
  }
});

router.delete("/:id", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getAuthorizedSession(req, "settings:write");
    const id = paramId(req);

    const existing = await prisma.menuItem.findFirst({
      where: { id, catererId: caterer.id }
    });
    if (!existing) {
      return res.status(404).json({ error: "Menu item not found." });
    }

    await prisma.menuItem.delete({
      where: { id }
    });

    return res.json({ success: true });
  } catch (e) {
    return handleRouteError(res, e, "Menu items");
  }
});

export const menuItemsRouter = router;
