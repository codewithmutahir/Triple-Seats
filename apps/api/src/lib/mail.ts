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

export function resendFromEmail(): string {
  return process.env.RESEND_FROM_EMAIL?.trim() || "Tripeseats <onboarding@resend.dev>";
}

/**
 * From header with the caterer's name as display name.
 * Address part still comes from RESEND_FROM_EMAIL (the Resend-verified sender).
 * Falls back to the default sender when no usable name is given.
 */
export function resendFromEmailFor(catererName: string | null | undefined): string {
  const base = resendFromEmail();
  const name = (catererName ?? "").replace(/[<>"\r\n]/g, "").trim().slice(0, 80);
  if (!name) return base;
  const match = base.match(/<([^>]+)>\s*$/);
  const address = match ? match[1] : base;
  return `${name} <${address}>`;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}
