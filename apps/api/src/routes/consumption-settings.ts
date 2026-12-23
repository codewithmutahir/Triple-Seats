import { prisma } from "@tripeseats/database";
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { getAuthorizedSession, getSessionWithAnyPermission } from "../lib/authorized-session";
import { parseIncrementChart } from "../lib/consumption-bands";
import { handleRouteError } from "../lib/route-errors";

const router = Router();

const percent = z.number().int().min(100, "Percent must be at least 100").max(300, "Percent must be at most 300");

const chartSchema = z.object({
  one: percent,
  two: percent,
  threePlus: percent
});

/** GET /api/consumption-settings — the caterer's increment chart (defaults if never saved). */
router.get("/", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getSessionWithAnyPermission(req, ["quotes:read", "settings:read"]);
    const row = await prisma.caterer.findUnique({
      where: { id: caterer.id },
      select: { consumptionIncrements: true }
    });
    return res.json({ increments: parseIncrementChart(row?.consumptionIncrements) });
  } catch (e) {
    return handleRouteError(res, e, "Consumption settings");
  }
});

/** PUT /api/consumption-settings — save the increment chart (percent: 1 item, 2 items, 3+ items). */
router.put("/", async (req: Request, res: Response) => {
  try {
    const { caterer } = await getAuthorizedSession(req, "settings:write");
    const parsed = chartSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid increment chart." });
    }
    const increments = parseIncrementChart(parsed.data);
    await prisma.caterer.update({
      where: { id: caterer.id },
      data: { consumptionIncrements: increments }
    });
    return res.json({ increments });
  } catch (e) {
    return handleRouteError(res, e, "Consumption settings");
  }
});

export { router as consumptionSettingsRouter };
