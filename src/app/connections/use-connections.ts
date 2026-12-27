"use client";

import { useEffect, useState } from "react";

import { useViewer } from "@/components/viewer";
import {
  getGuestSession,
  removeGuestConnection,
  saveGuestConnection,
  type GuestConnection,
} from "@/lib/guest-session";
import { trpc } from "@/lib/trpc/react";

export type LinkedPlatform = GuestConnection["platform"];

export interface LinkedAccount {
  id: string;
  platform: LinkedPlatform;
  username: string;
  /** The platform rejected the stored sign-in, or the player no longer exists. */
  broken: boolean;
  /** Sets the playing rating and the link that starts a game. */
  isPrimary: boolean;
}

/** Linked chess accounts, from the database or from this browser. */
export function useConnections() {
  const { isGuest } = useViewer();
  const utils = trpc.useUtils();
  const [guest, setGuest] = useState<GuestConnection[] | null>(null);
  useEffect(() => {
    if (isGuest) setGuest(getGuestSession().connections ?? []);
  }, [isGuest]);

  const list = trpc.connections.list.useQuery(undefined, {
    enabled: !isGuest,
  });
  // New games arrive in the background, so nobody has to press "import" first.
  const sync = trpc.import.sync.useMutation({
    onSuccess: () => utils.analysis.invalidate(),
  });
  const add = trpc.connections.add.useMutation({
    onSuccess: (linked) => {
      if (isGuest) {
        const session = saveGuestConnection({
          ...linked,
          status: "active",
          connectedAt: new Date().toISOString(),
        });
        setGuest(session.connections ?? []);
        return;
      }
      sync.mutate();
      return utils.connections.list.invalidate();
    },
  });
  const disconnect = trpc.connections.disconnect.useMutation({
    onSuccess: () => utils.connections.list.invalidate(),
  });

  const primary = trpc.connections.setPrimary.useMutation({
    onSuccess: () => utils.connections.list.invalidate(),
  });

  const accounts: LinkedAccount[] | null = isGuest
    ? (guest?.map((connection) => ({
        id: connection.id,
        platform: connection.platform,
        username: connection.externalUsername,
        broken: false,
        isPrimary: false,
      })) ?? null)
    : (list.data?.flatMap((connection) =>
        connection.platform === "lichess" || connection.platform === "chesscom"
          ? [
              {
                id: connection.id,
                platform: connection.platform,
                username: connection.externalUsername,
                broken: connection.status !== "active",
                isPrimary: connection.isPrimary,
              },
            ]
          : [],
      ) ?? null);

  return {
    /** Null while loading. */
    accounts,
    list,
    add,
    disconnect,
    primary,
    remove(account: LinkedAccount) {
      if (isGuest) {
        setGuest(removeGuestConnection(account.platform).connections ?? []);
      } else {
        disconnect.mutate({ id: account.id });
      }
    },
  };
}
