import { connectDB, disconnectDB } from "@tripeseats/database";

import { closeQueues, isQueueEnabled } from "./lib/queue/quote-send-queue";
import { startQuoteSendWorker } from "./workers/quote-send.worker";

/**
 * Background worker process. API se alag chalta hai (PDF/email ka CPU kaam API ko slow nahi karega).
 * Run: `pnpm worker` (dev) | `pnpm start:worker` (prod)
 */
async function start() {
  if (!isQueueEnabled()) {
    console.error("[worker] REDIS_URL missing — worker nahi chalega.");
    process.exit(1);
  }

  await connectDB();
  const quoteSendWorker = startQuoteSendWorker();
  console.log("[worker] quote-send worker started");

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[worker] ${signal} received, finishing in-flight jobs...`);
    try {
      // close() current jobs ko finish hone deta hai, phir connections band
      await quoteSendWorker.close();
      await closeQueues();
      await disconnectDB();
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

process.on("unhandledRejection", (reason) => {
  console.error("[worker][unhandledRejection]", reason);
});

start().catch((err) => {
  console.error("[worker] failed to start:", err);
  process.exit(1);
});
