import { prisma } from "@tripeseats/database";

import { cleanCatererName, FALLBACK_CATERER_NAME } from "./mail";

/** Caterer display name for a caterer id, or fallback. */
export async function catererDisplayNameById(catererId: string): Promise<string> {
  const caterer = await prisma.caterer.findUnique({
    where: { id: catererId },
    select: { name: true }
  });
  return cleanCatererName(caterer?.name) ?? FALLBACK_CATERER_NAME;
}

/** Caterer display name owned by an auth user, else the given user name, else fallback. */
export async function catererDisplayNameForUser(
  userId: string,
  userName?: string | null
): Promise<string> {
  const caterer = await prisma.caterer.findUnique({
    where: { userId },
    select: { name: true }
  });
  return (
    cleanCatererName(caterer?.name) ??
    cleanCatererName(userName) ??
    FALLBACK_CATERER_NAME
  );
}

/** Caterer display name whose owner account uses this email, or fallback. */
export async function catererDisplayNameForEmail(email: string): Promise<string> {
  const caterer = await prisma.caterer.findFirst({
    where: { user: { email: { equals: email, mode: "insensitive" } } },
    select: { name: true }
  });
  return cleanCatererName(caterer?.name) ?? FALLBACK_CATERER_NAME;
}
