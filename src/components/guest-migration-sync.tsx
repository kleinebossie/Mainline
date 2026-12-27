"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

import {
  clearGuestSession,
  getGuestSession,
  guestMigrationInput,
  hasGuestData,
} from "@/lib/guest-session";
import { trackFunnelEvent } from "@/lib/telemetry";
import { trpc } from "@/lib/trpc/react";

/** After sign-in, moves the training saved in this browser into the account. */
export function GuestMigrationSync() {
  const router = useRouter();
  const pathname = usePathname();
  const utils = trpc.useUtils();
  const started = useRef(false);

  // On failure the data stays in the browser, and the next page load tries again.
  const migrate = trpc.account.migrateGuestSession.useMutation({
    onSuccess: async (summary) => {
      clearGuestSession();
      trackFunnelEvent("guest_account_migrated", summary);
      if (summary.hasConstraints && pathname.startsWith("/onboarding")) {
        router.replace("/today");
      }
      await utils.invalidate();
    },
  });
  const { mutate } = migrate;

  useEffect(() => {
    if (started.current || !hasGuestData()) return;
    started.current = true;
    mutate(guestMigrationInput(getGuestSession()));
  }, [mutate]);

  return null;
}
