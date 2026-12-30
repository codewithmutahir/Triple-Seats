import { Resend } from "resend";

let resendClient: Resend | null | undefined;

/** Lazy singleton; returns null when `RESEND_API_KEY` is unset. */
export function getResend(): Resend | null {
  if (resendClient === undefined) {
    const key = process.env.RESEND_API_KEY?.trim();
    resendClient = key ? new Resend(key) : null;
  }
  return resendClient;
}

/** Shown only when no caterer name can be resolved (e.g. very first signup mail). */
export const FALLBACK_CATERER_NAME = "Catering Team";

/** Strip characters that break email headers / HTML attributes and cap length. */
export function cleanCatererName(name: string | null | undefined): string | null {
  const value = (name ?? "").replace(/[<>"\r\n]/g, "").trim().slice(0, 80);
  return value || null;
}

/** Sender address only (from RESEND_FROM_EMAIL, display name removed). */
function resendSenderAddress(): string {
  const raw = process.env.RESEND_FROM_EMAIL?.trim() || "onboarding@resend.dev";
  const match = raw.match(/<([^>]+)>\s*$/);
  return match ? match[1] : raw;
}

/**
 * From header with the caterer's name as display name.
 * Address comes from RESEND_FROM_EMAIL (the Resend-verified sender).
 * No platform name is ever used as the display name.
 */
export function resendFromEmailFor(catererName: string | null | undefined): string {
  const name = cleanCatererName(catererName) ?? FALLBACK_CATERER_NAME;
  return `${name} <${resendSenderAddress()}>`;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}
