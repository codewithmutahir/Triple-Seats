import * as Sentry from "@sentry/node";

import { initSentry } from "./lib/sentry";

import { connectDB, disconnectDB, prisma } from "@tripeseats/database";
import { toNodeHandler } from "better-auth/node";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";

import { auth } from "./lib/auth";
import { ensureCatererSlugSchema } from "./lib/ensure-caterer-slug-schema";
import { ensureCatererCloverSchema } from "./lib/ensure-caterer-clover-schema";
import { ensureCateringPackagesSchema } from "./lib/ensure-catering-packages-schema";
import { ensureQuotePackageSelectionsSchema } from "./lib/ensure-quote-package-selections";
import { ensureMenuPreferencesSchema } from "./lib/ensure-menu-preferences-schema";
import { ensureQuoteItemIdempotencySchema } from "./lib/ensure-quote-item-idempotency-schema";
import { ensureQuoteRevisionSchema } from "./lib/ensure-quote-revision-schema";
import { ensurePackageKitchenQtySchema } from "./lib/ensure-package-kitchen-qty-schema";
import { ensureEventServiceFieldsSchema } from "./lib/ensure-event-service-fields";
import { ensureEventTimeSchema } from "./lib/ensure-event-time";
import { ensurePaymentsSchema } from "./lib/ensure-payments-schema";
import { ensureQuoteStatusArchived } from "./lib/ensure-quote-status-archived";
import { ensureQuoteUnitEnum } from "./lib/ensure-quote-units";
import { allowedWebOrigins, isAllowedWebOrigin } from "./lib/origins";
import { logger } from "./lib/logger";
import { getResend } from "./lib/mail";
import { closeQueues } from "./lib/queue/quote-send-queue";
import { startBackgroundWorkers, type BackgroundWorkers } from "./workers/start-background-workers";
import { authWriteLimiter, generalLimiter, isLoadTestMode } from "./lib/rate-limit";
import { accountRouter } from "./routes/account";
import { bookingsRouter } from "./routes/bookings";
import { calendarRouter } from "./routes/calendar";
import { catererRouter } from "./routes/caterer";
import { caterersRouter } from "./routes/caterers";
import { dashboardRouter } from "./routes/dashboard";
import { eventsRouter } from "./routes/events";
import { leadsRouter } from "./routes/leads";
import { messagesRouter } from "./routes/messages";
import { consumptionSettingsRouter } from "./routes/consumption-settings";
import { menuCategoriesRouter } from "./routes/menu-categories";
import { menuItemsRouter } from "./routes/menu-items";
import { packagesRouter } from "./routes/packages";
import { paymentsRouter } from "./routes/payments";
import { handleCloverWebhook } from "./routes/clover-webhooks";
import { cloverOAuthRouter } from "./routes/clover-oauth";
import { quotesRouter } from "./routes/quotes";
import { reportsRouter } from "./routes/reports";
import { tasksRouter } from "./routes/tasks";
import { inviteRouter, teamRouter } from "./routes/team";
import { vendorCalendarRouter } from "./routes/vendor-calendar";

const REQUIRED_ENV = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "WEB_ORIGIN",
  "LEAD_INTAKE_CATERER_ID"
] as const;

function validateEnv() {
  if (process.env.NODE_ENV !== "production") {
    return;
  }
  let missing = false;
  for (const key of REQUIRED_ENV) {
    if (!process.env[key]?.trim()) {
      console.error(`❌ Missing required env var: ${key}`);
      missing = true;
    }
  }
  if (missing) {
    process.exit(1);
  }
  console.log("✅ All required env vars present");
}

function createApp() {
  const app = express();
  const isProd = process.env.NODE_ENV === "production";
  app.set("trust proxy", 1);

  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: false
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || isAllowedWebOrigin(origin)) {
          callback(null, true);
          return;
        }
        if (!isProd && allowedWebOrigins().includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true
    })
  );

  // Clover Hosted Checkout webhooks — raw body for signature verify; before express.json().
  app.get("/api/webhooks/clover", (_req, res) => res.status(200).json({ ok: true }));
  app.head("/api/webhooks/clover", (_req, res) => res.status(200).end());
  app.post(
    "/api/webhooks/clover",
    express.raw({ type: "*/*", limit: "1mb" }),
    (req, res) => {
      void handleCloverWebhook(req, res);
    }
  );

  app.use(express.json({ limit: "256kb" }));

  if (!isProd) {
    app.use((req, res, next) => {
      const t0 = Date.now();
      const { method, path } = req;

      res.on("finish", () => {
        const ms = Date.now() - t0;
        const emoji = ms > 2000 ? "🔴" : ms > 800 ? "🟡" : "🟢";
        console.log(`${emoji} [api] ${method} ${path} → ${res.statusCode} in ${ms}ms`);
      });
      next();
    });
  }

  app.get("/health/live", (_req, res) => {
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version ?? "1.0.0",
      ...(!isProd ? { loadTestMode: isLoadTestMode() } : {})
    });
  });

  app.get("/health/ready", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        status: "ok",
        db: "connected",
        timestamp: new Date().toISOString()
      });
    } catch {
      res.status(503).json({
        status: "error",
        db: "disconnected",
        timestamp: new Date().toISOString()
      });
    }
  });

  app.get("/health", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: "ok", db: "connected" });
    } catch {
      res.status(503).json({ status: "error" });
    }
  });

  app.get("/api/meta", (_req, res) => {
    res.json({
      features: {
        dashboardAll: true,
        calendarInit: true,
        quoteBuilder: true
      }
    });
  });

  app.post("/api/observability-test", (_req, res) => {
    if (!isProd) {
      return res.status(404).json({ ok: false, error: "Production only." });
    }
    if (!process.env.SENTRY_DSN) {
      return res.status(503).json({ ok: false, error: "SENTRY_DSN not configured." });
    }
    Sentry.captureException(new Error("Tripeseats API Sentry observability test"), {
      tags: { observability_test: "true", service: "api" }
    });
    return res.json({ ok: true });
  });

  app.use("/api/auth/sign-in", authWriteLimiter);
  app.use("/api/auth/sign-up", authWriteLimiter);
  app.use("/api/auth/sign-in/magic-link", authWriteLimiter);
  app.use("/api/account/set-password", authWriteLimiter);
  app.use("/api/auth/forgot-password", authWriteLimiter);
  app.use("/api/auth/reset-password", authWriteLimiter);
  app.use("/api/auth", toNodeHandler(auth));

  app.use("/api", generalLimiter);
  app.use("/api/account", accountRouter);
  app.use("/api/caterer", catererRouter);
  app.use("/api/clover", cloverOAuthRouter);
  app.use("/api/caterers", caterersRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/bookings", bookingsRouter);
  app.use("/api/calendar", calendarRouter);
  app.use("/api/vendor-calendar", vendorCalendarRouter);
  app.use("/api/events", eventsRouter);
  app.use("/api/leads", leadsRouter);
  app.use("/api/messages", messagesRouter);
  app.use("/api/menu-categories", menuCategoriesRouter);
  app.use("/api/consumption-settings", consumptionSettingsRouter);
  app.use("/api/menu-items", menuItemsRouter);
  app.use("/api/packages", packagesRouter);
  app.use("/api/payments", paymentsRouter);
  app.use("/api/quotes", quotesRouter);
  app.use("/api/reports", reportsRouter);
  app.use("/api/tasks", tasksRouter);
  app.use("/api/team", teamRouter);
  app.use("/api/invite", inviteRouter);

  Sentry.setupExpressErrorHandler(app);

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const e = err as { status?: number; statusCode?: number; message?: string; stack?: string };
    const status = e.status ?? e.statusCode ?? 500;

    if (status >= 500) {
      logger.error("Request failed", {
        method: req.method,
        path: req.path,
        status,
        message: e.message,
        stack: isProd ? undefined : e.stack
      });
    }

    return res.status(status).json({
      error: isProd && status >= 500 ? "Something went wrong" : (e.message ?? "Unknown error")
    });
  });

  return app;
}

async function connectDbAndEnsureSchema() {
  try {
    await connectDB();
    await ensureCatererSlugSchema();
    await ensureCatererCloverSchema();
    await ensureCateringPackagesSchema();
    await ensureEventServiceFieldsSchema();
    await ensureMenuPreferencesSchema();
    await ensureQuoteItemIdempotencySchema();
    await ensureQuoteRevisionSchema();
    await ensurePackageKitchenQtySchema();
    await ensureEventTimeSchema();
    await ensureQuoteStatusArchived();
    await ensurePaymentsSchema();
    await ensureQuoteUnitEnum();
    await ensureQuotePackageSelectionsSchema();
    console.log("[db] Schema checks complete");
  } catch (err) {
    console.error("[db] Startup schema/connect failed — API still listening for /health/live:", err);
  }
}

async function start() {
  validateEnv();

  const port = Number(process.env.PORT ?? process.env.API_PORT ?? 4000);
  const host = process.env.HOST ?? "0.0.0.0";

  const app = createApp();
  const server = app.listen(port, host, () => {
    console.log(`✅ API ready on port ${port}`);
    console.log(`   Environment: ${process.env.NODE_ENV ?? "development"}`);
    console.log(`   Auth URL: ${process.env.BETTER_AUTH_URL ?? "(not set)"}`);
  });
  server.setTimeout(120_000);
  server.requestTimeout = 120_000;
  server.headersTimeout = 125_000;

  void initSentry();

  const resend = getResend();
  if (resend) {
    console.log("Resend: API key loaded (transactional + Better Auth emails).");
  } else if (process.env.NODE_ENV === "production") {
    console.warn("Resend: RESEND_API_KEY missing — emails disabled.");
  } else {
    console.warn("Resend: RESEND_API_KEY missing — lead emails and auth emails disabled.");
  }

  void connectDbAndEnsureSchema();

  // Quote send worker API ke andar chalega (default). QUOTE_WORKER_IN_API=false se band.
  if (process.env.QUOTE_WORKER_IN_API !== "false") {
    backgroundWorkers = startBackgroundWorkers();
    if (backgroundWorkers) {
      console.log("[worker] quote-send worker started in API process");
    }
  }
}

let backgroundWorkers: BackgroundWorkers | null = null;

process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err);
  process.exit(1);
});

process.on("SIGTERM", async () => {
  console.log("SIGTERM received, shutting down...");
  await backgroundWorkers?.close();
  await closeQueues();
  await disconnectDB();
  process.exit(0);
});

process.on("SIGINT", async () => {
  console.log("SIGINT received, shutting down...");
  await closeQueues();
  await disconnectDB();
  process.exit(0);
});

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
