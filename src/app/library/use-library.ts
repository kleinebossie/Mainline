"use client";

import { useMemo } from "react";

import { useConstraints } from "@/components/use-constraints";
import { useViewer } from "@/components/viewer";
import { EMPTY_CONSTRAINTS, ownedRefs } from "@/lib/constraints";
import { getGuestSession, guestLinkedRating } from "@/lib/guest-session";
import { trpc } from "@/lib/trpc/react";

/** Books for this player's level, with the ones they own marked. */
export function useLibrary() {
  const { isGuest } = useViewer();
  const owner = useConstraints();
  const { constraints } = owner;
  const guest = useMemo(() => {
    if (!isGuest || constraints === undefined) return undefined;
    const session = getGuestSession();
    const { formatPrefs, ...rest } = constraints ?? EMPTY_CONSTRAINTS;
    return {
      rating:
        guestLinkedRating(session) ??
        session.baseline?.tacticalRatingEstimate ??
        null,
      targetFocus: formatPrefs.targetFocus,
      ownedRefs: ownedRefs(rest),
    };
  }, [constraints, isGuest]);
  const library = trpc.library.get.useQuery(isGuest ? { guest } : {}, {
    enabled: !isGuest || guest !== undefined,
    // A new owned book changes the input. The list must not flash away.
    placeholderData: (previous) => previous,
  });
  return { library, owner };
}
