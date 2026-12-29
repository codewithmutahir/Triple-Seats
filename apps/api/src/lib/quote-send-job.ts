import type { Prisma } from "@tripeseats/database";
import { prisma } from "@tripeseats/database";

import { getResend, resendFromEmailFor } from "./mail";
import { loadQuoteForCaterer } from "./quote-package-mutations";
import { formatTierLabel, getActiveTier } from "./quote-totals";
import type { QuoteWithRelations } from "./quote-serialize";
import { persistQuoteTotals } from "./persist-quote-totals";
import { loadMenuPreferencesForEvent } from "./menu-preferences";
import type { CustomerTypeValue } from "./event-customer-types";

export type SessionCaterer = Prisma.CatererGetPayload<Record<string, never>>;

async function loadQuotePdf() {
  return import("./quote-pdf.js");
}

async function applySendTierFixes(
  quoteId: string,
  catererId: string,
  lineItems: QuoteWithRelations["lineItems"],
  guestCount: number,
  customerType: CustomerTypeValue
) {
  const tierUpdates: Prisma.PrismaPromise<unknown>[] = [];

  for (const item of lineItems) {
    if (item.unitType !== "tiered_per_head" || item.appliedTier != null) continue;

    const pkg = item.packageId
      ? await prisma.cateringPackage.findFirst({
          where: { id: item.packageId, catererId },
          include: { tiers: { orderBy: { minGuests: "asc" } } }
        })
      : null;

    const activeTier = pkg ? getActiveTier(pkg.tiers, guestCount, customerType) : null;
    if (activeTier) {
      tierUpdates.push(
        prisma.quoteLineItem.update({
          where: { id: item.id },
          data: {
            appliedTier: activeTier.pricePerHead,
            appliedTierLabel: formatTierLabel(activeTier),
            unitPrice: activeTier.pricePerHead,
            notes: formatTierLabel(activeTier)
          }
        })
      );
    }
  }

  if (tierUpdates.length > 0) {
    await prisma.$transaction(tierUpdates);
  }
}

/**
 * Quote PDF banakar guest ko email bhejta hai.
 * Error hone par THROW karta hai, taaki BullMQ retry kar sake.
 * `status` update (sent / send_failed) caller ka kaam hai.
 *
 * `idempotencyKey` Resend ko bheja jata hai — same job ke retry par
 * guest ko duplicate email nahi jayega.
 */
export async function sendQuoteEmail(
  quoteId: string,
  catererId: string,
  idempotencyKey: string
): Promise<void> {
  const quote = await loadQuoteForCaterer(quoteId, catererId);
  if (!quote) {
    throw new Error(`Quote ${quoteId} not found for send job.`);
  }

  const guestEmail = quote.event?.primaryGuest?.email?.trim();
  if (!guestEmail) {
    throw new Error(`Quote ${quoteId} has no guest email.`);
  }

  const caterer = await prisma.caterer.findUnique({ where: { id: catererId } });
  if (!caterer) {
    throw new Error(`Caterer ${catererId} not found for send job.`);
  }

  const guestCount = quote.event?.guestCountEstimate ?? 0;
  const customerType = quote.event?.customerType ?? "b2c";

  await applySendTierFixes(quoteId, catererId, quote.lineItems, guestCount, customerType);

  const quoteForSend = await loadQuoteForCaterer(quoteId, catererId);
  if (!quoteForSend) {
    throw new Error(`Quote ${quoteId} not found after tier fixes.`);
  }

  const resend = getResend();
  if (!resend) {
    throw new Error("Email service is not configured.");
  }

  const quoteData = quoteForSend as QuoteWithRelations;
  const { generateQuotePdfBuffer, buildQuoteEmailHtml } = await loadQuotePdf();
  const pdfBuffer = await generateQuotePdfBuffer(quoteData, { name: caterer.name });
  if (!pdfBuffer.length) {
    throw new Error("Generated PDF was empty.");
  }

  const menuPreferences = await loadMenuPreferencesForEvent(quoteData.eventId);
  const html = buildQuoteEmailHtml(quoteData, caterer, menuPreferences);

  const { error: sendError } = await resend.emails.send(
    {
      from: resendFromEmailFor(caterer.name),
      to: guestEmail,
      subject: `Your Catering Quote from ${caterer.name}`,
      html,
      attachments: [
        {
          filename: `quote-${quoteId}.pdf`,
          content: pdfBuffer.toString("base64")
        }
      ]
    },
    { idempotencyKey }
  );
  if (sendError) {
    throw sendError;
  }

  await prisma.quote.update({
    where: { id: quoteId },
    data: { status: "sent" }
  });

  await persistQuoteTotals(quoteId);
}

/** Queue band hone par (dev fallback) inline chalane ke liye. Error par status `send_failed`. */
export async function sendQuoteEmailInline(quoteId: string, catererId: string): Promise<void> {
  try {
    await sendQuoteEmail(quoteId, catererId, `quote-send/${quoteId}/inline/${Date.now()}`);
  } catch (err) {
    if (process.env.NODE_ENV !== "production") {
      console.error(`Quote send failed for ${quoteId}:`, err);
    } else {
      console.error(`Quote send failed for ${quoteId}:`, err instanceof Error ? err.message : err);
    }
    await prisma.quote.updateMany({
      where: { id: quoteId, catererId },
      data: { status: "send_failed" }
    });
  }
}
