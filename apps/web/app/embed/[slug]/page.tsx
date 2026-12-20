import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";

import { LeadIntakeFormEmbed } from "@/components/lead/lead-intake-form-embed";
import { isPublicBookSlug } from "@/lib/tenant-host";

function internalApiOrigin(): string {
  return process.env.INTERNAL_API_URL?.replace(/\/+$/, "") ?? "http://127.0.0.1:4000";
}

/** Get the public-facing origin for API calls from the embed */
async function getPublicOrigin(): Promise<string> {
  const headersList = await headers();
  const host = headersList.get("host") ?? headersList.get("x-forwarded-host");
  const proto = headersList.get("x-forwarded-proto") ?? "https";
  if (host) return `${proto}://${host}`;
  // Fallback to env
  return process.env.NEXT_PUBLIC_ROOT_DOMAIN
    ? `https://${process.env.NEXT_PUBLIC_ROOT_DOMAIN}`
    : "";
}

async function fetchCaterer(slug: string) {
  const res = await fetch(`${internalApiOrigin()}/api/caterers/${encodeURIComponent(slug)}`, {
    next: { revalidate: 60 }
  });
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const data = (await res.json()) as { caterer?: { name: string; slug: string } };
  return data.caterer ?? null;
}

// Next 15: params aur searchParams Promise hain
type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ accent?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = (await params).slug?.trim().toLowerCase();
  if (!slug || !isPublicBookSlug(slug)) {
    return { title: "Request a Quote", robots: { index: false, follow: false } };
  }
  const caterer = await fetchCaterer(slug);
  const name = caterer?.name ?? "Catering";
  return {
    title: name,
    description: `Request a catering quote from ${name}.`,
    robots: { index: false, follow: false }
  };
}

export default async function EmbedPage({ params, searchParams }: PageProps) {
  const slug = (await params).slug?.trim().toLowerCase();
  if (!slug || !isPublicBookSlug(slug)) notFound();

  const caterer = await fetchCaterer(slug);
  if (!caterer) notFound();

  const { accent } = await searchParams;
  const accentColor = accent?.startsWith("#")
    ? accent
    : accent
      ? `#${accent}`
      : "#1B2A4A";

  const apiBaseUrl = await getPublicOrigin();

  return (
    <LeadIntakeFormEmbed
      catererSlug={caterer.slug}
      catererName={caterer.name}
      apiBaseUrl={apiBaseUrl}
      accentColor={accentColor}
    />
  );
}

