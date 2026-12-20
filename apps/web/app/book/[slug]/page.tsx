import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LeadIntakeForm } from "@/components/lead/lead-intake-form";
import { isPublicBookSlug } from "@/lib/tenant-host";

function internalApiOrigin(): string {
  return process.env.INTERNAL_API_URL?.replace(/\/+$/, "") ?? "http://127.0.0.1:4000";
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

// Next 15: params Promise hai
type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = (await params).slug?.trim().toLowerCase();
  if (!slug || !isPublicBookSlug(slug)) {
    return { title: "Request a Quote" };
  }
  const caterer = await fetchCaterer(slug);
  const name = caterer?.name ?? "Catering";
  return {
    title: name,
    description: `Request a catering quote from ${name}.`,
    openGraph: {
      title: name,
      description: `Request a catering quote from ${name}.`,
      type: "website"
    }
  };
}

export default async function TenantBookPage({ params }: PageProps) {
  const slug = (await params).slug?.trim().toLowerCase();
  if (!slug || !isPublicBookSlug(slug)) notFound();

  const caterer = await fetchCaterer(slug);
  if (!caterer) notFound();

  return <LeadIntakeForm catererSlug={caterer.slug} catererName={caterer.name} />;
}
