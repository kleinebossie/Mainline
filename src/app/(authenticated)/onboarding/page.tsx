import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { Setup } from "@/app/onboarding/setup";
import { prisma } from "@/db/client";
import { isOnboardingComplete, TRAINING_HOME_PATH } from "@/server/onboarding";
import { getSession } from "@/server/session";

export const metadata: Metadata = { title: "Setup" };

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string }>;
}) {
  const [session, { step }] = await Promise.all([getSession(), searchParams]);
  // Reloading the optional last step must not end the setup.
  if (
    session?.user &&
    step !== "account" &&
    (await isOnboardingComplete(prisma, session.user.id))
  ) {
    redirect(TRAINING_HOME_PATH);
  }
  return (
    <Suspense>
      <Setup />
    </Suspense>
  );
}
