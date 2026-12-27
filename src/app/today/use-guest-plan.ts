"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { isSameUtcDay } from "@/app/today/today-copy";
import {
  getGuestSession,
  guestPlanInput,
  saveGuestPlan,
  type GuestSessionData,
} from "@/lib/guest-session";
import { trpc } from "@/lib/trpc/react";

const isClosed = (item: { status: string }) =>
  item.status === "done" || item.status === "skipped";

/** Today's plan for a guest. It builds one when there is none, or when the day changed. */
export function useGuestPlan() {
  const [session, setSession] = useState<GuestSessionData | null>(null);
  const plan = trpc.guest.plan.useMutation();
  const { mutateAsync } = plan;
  const started = useRef(false);

  const refresh = useCallback(() => setSession(getGuestSession()), []);

  const build = useCallback(async () => {
    const current = getGuestSession();
    const { program } = current;
    const closed =
      program && isSameUtcDay(new Date(program.scheduledDate), new Date())
        ? program.items.filter(isClosed)
        : [];
    try {
      const next = await mutateAsync(guestPlanInput(current, closed));
      setSession(saveGuestPlan(next, closed));
      return true;
    } catch {
      setSession(getGuestSession());
      return false;
    }
  }, [mutateAsync]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const { program, planStale } = getGuestSession();
    if (
      program &&
      !planStale &&
      isSameUtcDay(new Date(program.scheduledDate), new Date())
    ) {
      refresh();
    } else {
      void build();
    }
  }, [build, refresh]);

  return {
    session,
    refresh,
    build,
    building: plan.isPending,
    error: plan.error,
  };
}
