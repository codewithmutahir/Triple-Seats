import { prisma } from "@tripeseats/database";
import { Worker, type Job } from "bullmq";

import { sendQuoteEmail } from "../lib/quote-send-job";
import {
  createRedisConnection,
  QUOTE_SEND_QUEUE,
  quoteSendJobSchema,
  type QuoteSendJobData
} from "../lib/queue/quote-send-queue";

async function handleQuoteSendJob(job: Job<QuoteSendJobData>): Promise<void> {
  const { quoteId, catererId } = quoteSendJobSchema.parse(job.data);
  // Job id same rehta hai retry par → Resend idempotency se duplicate email nahi
  await sendQuoteEmail(quoteId, catererId, `quote-send/${quoteId}/${job.id}`);
}

export function startQuoteSendWorker(): Worker<QuoteSendJobData> {
  const concurrency = Math.max(1, Number(process.env.QUOTE_SEND_CONCURRENCY ?? 3) || 3);

  const worker = new Worker<QuoteSendJobData>(QUOTE_SEND_QUEUE, handleQuoteSendJob, {
    connection: createRedisConnection(),
    concurrency
  });

  worker.on("completed", (job) => {
    if (process.env.NODE_ENV !== "production") {
      console.log(`[worker] quote-send done quote=${job.data.quoteId} job=${job.id}`);
    }
  });

  // Sirf last attempt fail hone par status `send_failed` — beech ke retry mein nahi
  worker.on("failed", async (job, err) => {
    if (!job) return;
    console.error(
      `[worker] quote-send failed quote=${job.data.quoteId} attempt=${job.attemptsMade}:`,
      process.env.NODE_ENV !== "production" ? err : err.message
    );
    const maxAttempts = job.opts.attempts ?? 1;
    if (job.attemptsMade < maxAttempts) return;

    try {
      await prisma.quote.updateMany({
        where: { id: job.data.quoteId, catererId: job.data.catererId },
        data: { status: "send_failed" }
      });
    } catch (updateErr) {
      console.error("[worker] could not mark quote send_failed:", updateErr);
    }
  });

  return worker;
}
