/**
 * One-off: restore Better Auth credential passwords for users whose hashes were
 * removed by magic-link sign-in (Better Auth 1.7 unverified-account cleanup).
 *
 * Usage (from apps/api):
 *   pnpm exec tsx src/scripts/restore-user-passwords.ts
 *
 * Set RESTORE_PASSWORD_EMAILS=email1@x.com,email2@y.com
 * Set RESTORE_PASSWORD=your-password-here
 */
import { config } from "dotenv";
import { resolve } from "node:path";

config({ path: resolve(process.cwd(), ".env") });

async function main() {
  const rawEmails = process.env.RESTORE_PASSWORD_EMAILS?.trim();
  const password = process.env.RESTORE_PASSWORD?.trim();

  if (!rawEmails || !password) {
    console.error("Set RESTORE_PASSWORD_EMAILS and RESTORE_PASSWORD in the environment.");
    process.exit(1);
  }

  const emails = rawEmails
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (emails.length === 0) {
    console.error("No emails provided.");
    process.exit(1);
  }

  const { hashPassword } = await import("better-auth/crypto");
  const { prisma } = await import("@tripeseats/database");

  const issuer = "local:credential";
  const hashed = await hashPassword(password);

  for (const email of emails) {
    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: {
        id: true,
        email: true,
        emailVerified: true,
        accounts: {
          where: { providerId: "credential" },
          select: { id: true, issuer: true, accountId: true, password: true }
        }
      }
    });

    if (!user) {
      console.error(`User not found: ${email}`);
      continue;
    }

    const credential = user.accounts[0];

    if (credential) {
      await prisma.account.update({
        where: { id: credential.id },
        data: { password: hashed, issuer, accountId: user.id, updatedAt: new Date() }
      });
      console.log(`Updated credential account for ${user.email}`);
    } else {
      await prisma.account.create({
        data: {
          userId: user.id,
          providerId: "credential",
          issuer,
          accountId: user.id,
          password: hashed
        }
      });
      console.log(`Created credential account for ${user.email}`);
    }

    if (!user.emailVerified) {
      await prisma.user.update({
        where: { id: user.id },
        data: { emailVerified: true }
      });
      console.log(`Marked ${user.email} as emailVerified`);
    }
  }

  await prisma.$disconnect();
  console.log("Done.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
