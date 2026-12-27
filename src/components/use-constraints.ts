"use client";

import { useEffect, useState } from "react";

import { useViewer } from "@/components/viewer";
import type { ConstraintsInput } from "@/lib/constraints";
import { getGuestSession, saveGuestConstraints } from "@/lib/guest-session";
import { trpc } from "@/lib/trpc/react";

/** Time, formats, and goals, from the database or from this browser. */
export function useConstraints() {
  const { isGuest } = useViewer();
  const utils = trpc.useUtils();
  const query = trpc.constraints.getCurrent.useQuery(undefined, {
    enabled: !isGuest,
  });
  const [guest, setGuest] = useState<ConstraintsInput | null | undefined>();
  useEffect(() => {
    if (isGuest) setGuest(getGuestSession().constraints);
  }, [isGuest]);
  const mutation = trpc.constraints.save.useMutation({
    onSuccess: (saved) =>
      utils.constraints.getCurrent.setData(undefined, saved),
  });

  return {
    /** Undefined while loading, null when nothing is saved yet. */
    constraints: isGuest ? guest : query.data,
    query,
    saving: mutation.isPending,
    error: mutation.error,
    /** Resolves to false when the save failed. The error is in `error`. */
    async save(next: ConstraintsInput): Promise<boolean> {
      if (isGuest) {
        setGuest(saveGuestConstraints(next).constraints);
        return true;
      }
      try {
        await mutation.mutateAsync(next);
        return true;
      } catch {
        return false;
      }
    },
  };
}
