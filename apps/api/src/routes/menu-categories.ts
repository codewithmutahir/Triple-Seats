import { Prisma, prisma } from "@tripeseats/database";
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { getAuthorizedSession, getSessionWithAnyPermission } from "../lib/authorized-session";
import {
  CATEGORY_LABEL_MAX,
  ensureBuiltInCategories,
  slugifyCategoryLabel
} from "../lib/menu-categories";
import { handleRouteError } from "../lib/route-errors";

const router = Router();

function paramId(req: Request, key = "id"): string {
  const raw = req.params[key];
  return Array.isArray(raw) ? raw[0]! : String(raw);
}

const labelSchema = z.object({
  label: z.string().trim().min(1, "Category name is required").max(CATEGORY_LABEL_MAX)
});

function serializeCategory(row: {
  id: string;
  slug: string;
  label: string;
  isBuiltIn: boolean;
  sortOrder: number;
}) {
  return {
    id: row.id,
    slug: row.slug,
    label: row.label,
    isBuiltIn: row.isBuiltIn,
    sortOrder: row.sortOrder
  };
}

/** GET /api/menu-categories — built-ins + caterer-defined, in display order. */
router.get("/", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getSessionWithAnyPermission(req, ["quotes:read", "settings:read"]);
    await ensureBuiltInCategories(caterer.id);
    const rows = await prisma.menuCategory.findMany({
      where: { catererId: caterer.id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }]
    });
    return res.json({ categories: rows.map(serializeCategory) });
  } catch (e) {
    return handleRouteError(res, e, "Menu categories");
  }
});

/** POST /api/menu-categories — add a custom category (slug derived from the typed name). */
router.post("/", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getAuthorizedSession(req, "settings:write");
    const parsed = labelSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid category name." });
    }

    const label = parsed.data.label;
    const slug = slugifyCategoryLabel(label);
    if (!slug) {
      return res.status(400).json({ error: "Category name needs at least one letter or number." });
    }

    await ensureBuiltInCategories(caterer.id);
    const duplicate = await prisma.menuCategory.findFirst({
      where: { catererId: caterer.id, slug },
      select: { id: true }
    });
    if (duplicate) {
      return res.status(409).json({ error: "A category with this name already exists." });
    }

    const last = await prisma.menuCategory.findFirst({
      where: { catererId: caterer.id },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true }
    });

    const created = await prisma.menuCategory.create({
      data: {
        catererId: caterer.id,
        slug,
        label,
        isBuiltIn: false,
        sortOrder: (last?.sortOrder ?? 0) + 1
      }
    });
    return res.status(201).json({ category: serializeCategory(created) });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return res.status(409).json({ error: "A category with this name already exists." });
    }
    return handleRouteError(res, e, "Menu categories");
  }
});

/**
 * PATCH /api/menu-categories/:id — rename (label only).
 * The slug is kept on purpose: items and quote lines reference it, so renaming never rewrites data.
 */
router.patch("/:id", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getAuthorizedSession(req, "settings:write");
    const id = paramId(req);
    const parsed = labelSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid category name." });
    }

    const existing = await prisma.menuCategory.findFirst({
      where: { id, catererId: caterer.id }
    });
    if (!existing) {
      return res.status(404).json({ error: "Category not found." });
    }

    const updated = await prisma.menuCategory.update({
      where: { id },
      data: { label: parsed.data.label }
    });
    return res.json({ category: serializeCategory(updated) });
  } catch (e) {
    return handleRouteError(res, e, "Menu categories");
  }
});

/**
 * DELETE /api/menu-categories/:id — blocked while any menu item or quote line uses the slug.
 * Kitchen quantity rows for this slug (package config) are removed in the same transaction.
 */
router.delete("/:id", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getAuthorizedSession(req, "settings:write");
    const id = paramId(req);

    const existing = await prisma.menuCategory.findFirst({
      where: { id, catererId: caterer.id }
    });
    if (!existing) {
      return res.status(404).json({ error: "Category not found." });
    }

    const [menuItemCount, quoteLineCount] = await Promise.all([
      prisma.menuItem.count({ where: { catererId: caterer.id, category: existing.slug } }),
      prisma.quoteLineItem.count({
        where: { category: existing.slug, quote: { catererId: caterer.id } }
      })
    ]);
    if (menuItemCount > 0 || quoteLineCount > 0) {
      return res.status(409).json({
        error: "This category is in use by menu items or quotes. Move or remove those first.",
        code: "CATEGORY_IN_USE",
        menuItemCount,
        quoteLineCount
      });
    }

    await prisma.$transaction([
      prisma.packageKitchenQty.deleteMany({
        where: { category: existing.slug, package: { catererId: caterer.id } }
      }),
      prisma.menuCategory.delete({ where: { id } })
    ]);
    return res.json({ ok: true });
  } catch (e) {
    return handleRouteError(res, e, "Menu categories");
  }
});

export { router as menuCategoriesRouter };
