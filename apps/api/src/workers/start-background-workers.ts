import { isQueueEnabled } from "../lib/queue/quote-send-queue";
import { startQuoteSendWorker } from "./quote-send.worker";

export type BackgroundWorkers = {
  close: () => Promise<void>;
};

/**
 * API process ke andar background workers start karta hai (Hostinger single Node app ke liye).
 * REDIS_URL nahi hai to null return karta hai — API normal chalti rahegi.
 * Alag process chahiye to `src/worker.ts` use karo.
 */
export function startBackgroundWorkers(): BackgroundWorkers | null {
  if (!isQueueEnabled()) return null;

  const quoteSend = startQuoteSendWorker();
  return {
    close: () => quoteSend.close()
  };
}
