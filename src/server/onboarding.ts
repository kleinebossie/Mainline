// Setup guard. A session needs a time budget and at least one format, so those come first.
// A linked account and the level check make the first sessions better, but both are optional.

import { redirect } from "next/navigation";
import type { PrismaClient } from "@prisma/client";

import { formatPrefsSchema } from "@/lib/constraints";

type Db = Pick<PrismaClient, "constraintSet">;

export const ONBOARDING_HOME_PATH = "/onboarding";
export const TRAINING_HOME_PATH = "/today";

export async function isOnboardingComplete(
  db: Db,
  userId: string,
): Promise<boolean> {
  const row = await db.constraintSet.findFirst({
    where: { userId, isCurrent: true },
    orderBy: { version: "desc" },
    select: { formatPrefs: true },
  });
  const prefs = formatPrefsSchema.safeParse(row?.formatPrefs);
  return prefs.success && prefs.data.formats.length > 0;
}

/** The single landing rule used after authentication and from the public root. */
export async function getPostAuthDestination(
  db: Db,
  userId: string,
): Promise<typeof ONBOARDING_HOME_PATH | typeof TRAINING_HOME_PATH> {
  return (await isOnboardingComplete(db, userId))
    ? TRAINING_HOME_PATH
    : ONBOARDING_HOME_PATH;
}

/** Call this in protected layouts, after the session check. */
export async function requireOnboardingComplete(
  db: Db,
  userId: string,
): Promise<void> {
  if (!(await isOnboardingComplete(db, userId))) redirect(ONBOARDING_HOME_PATH);
}
