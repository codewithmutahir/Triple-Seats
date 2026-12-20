import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { z } from "zod";

export const QUOTE_SEND_QUEUE = "quote-send";

/** Job payload: sirf IDs. Worker DB se fresh data padhta hai (PII Redis mein nahi jata). */
export const quoteSendJobSchema = z.object({
  quoteId: z.string().min(1),
  catererId: z.string().min(1)
});
export type QuoteSendJobData = z.infer<typeof quoteSendJobSchema>;

export const QUOTE_SEND_ATTEMPTS = 5;
const ENQUEUE_TIMEOUT_MS = 5_000;

export function isQueueEnabled(): boolean {
  return Boolean(process.env.REDIS_URL?.trim());
}

/** Har Redis connection alag (BullMQ Worker ko blocking connection chahiye). */
export function createRedisConnection(): Redis {
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    throw new Error("REDIS_URL is not set.");
  }
  return new Redis(url, {
    // BullMQ requirement: worker/queue commands ko retry karne do, fail mat karo
    maxRetriesPerRequest: null
  });
}

let producerConnection: Redis | null = null;
let quoteSendQueue: Queue<QuoteSendJobData> | null = null;

function getQuoteSendQueue(): Queue<QuoteSendJobData> {
  if (!quoteSendQueue) {
    producerConnection = createRedisConnection();
    quoteSendQueue = new Queue<QuoteSendJobData>(QUOTE_SEND_QUEUE, {
      connection: producerConnection
    });
  }
  return quoteSendQueue;
}

/**
 * Quote send job enqueue karta hai.
 * Duplicate guard route mein DB status (CAS) se hota hai, isliye jobId fixed nahi rakhte —
 * warna completed job ka jobId block kar dega aur resend kabhi nahi hoga.
 */
export async function enqueueQuoteSend(data: QuoteSendJobData): Promise<void> {
  const payload = quoteSendJobSchema.parse(data);
  const add = getQuoteSendQueue().add("send", payload, {
    attempts: QUOTE_SEND_ATTEMPTS,
    backoff: { type: "exponential", delay: 5_000 },
    removeOnComplete: true,
    removeOnFail: { age: 7 * 24 * 60 * 60, count: 1000 }
  });

  // Redis down ho to BullMQ add hang kar sakta hai — timeout lagao
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Queue enqueue timed out.")), ENQUEUE_TIMEOUT_MS);
  });
  try {
    await Promise.race([add, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function closeQueues(): Promise<void> {
  if (quoteSendQueue) {
    await quoteSendQueue.close();
    quoteSendQueue = null;
  }
  if (producerConnection) {
    producerConnection.disconnect();
    producerConnection = null;
  }
}
