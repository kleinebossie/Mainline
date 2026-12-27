"use client";

import { useCallback, useEffect, useState } from "react";

import { useConnections } from "@/app/connections/use-connections";
import { useViewer } from "@/components/viewer";
import {
  mergeFetchedIntoGuestGamesCache,
  readGuestGamesCache,
  type GuestCachedGame,
} from "@/lib/guest-games";
import { getGuestSession } from "@/lib/guest-session";
import { trpc } from "@/lib/trpc/react";

export interface ListedGame {
  id: string;
  platform: string;
  playedAt: Date | string | null;
  color: string | null;
  result: string | null;
  timeControl?: string | null;
  opening?: string | null;
  opponent?: string | null;
  opponentRating?: number | null;
  analyzed: boolean;
  pgn: string;
}

const newestFirst = (a: GuestCachedGame, b: GuestCachedGame) =>
  Date.parse(b.playedAt ?? "0") - Date.parse(a.playedAt ?? "0");

/** Recent public games of the linked accounts, stored in this browser. */
export function useGuestGames() {
  const [games, setGames] = useState<GuestCachedGame[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [fetching, setFetching] = useState(false);
  const { mutateAsync } = trpc.analysis.fetchGuestGames.useMutation();

  const reload = useCallback(
    () => setGames([...readGuestGamesCache()].sort(newestFirst)),
    [],
  );
  const fetchGames = useCallback(async () => {
    setFetching(true);
    setError(null);
    for (const { platform, externalUsername } of getGuestSession()
      .connections ?? []) {
      try {
        mergeFetchedIntoGuestGamesCache(
          await mutateAsync({ platform, username: externalUsername }),
        );
      } catch (cause) {
        // The other account may still answer.
        setError(cause);
      }
    }
    reload();
    setFetching(false);
  }, [mutateAsync, reload]);

  return { games, reload, fetchGames, fetching, error };
}

/** The game list, from the database or from this browser. */
export function useGames() {
  const { isGuest } = useViewer();
  const connections = useConnections();
  const guest = useGuestGames();
  const utils = trpc.useUtils();
  const library = trpc.analysis.library.useQuery(undefined, {
    enabled: !isGuest,
  });
  const sync = trpc.import.sync.useMutation({
    onSuccess: () => utils.analysis.invalidate(),
  });
  const failedSync = sync.data?.errors.length ? sync.data.errors : null;

  // A visitor who just linked an account should not have to ask for the games.
  const { reload, fetchGames } = guest;
  const linked =
    connections.accounts?.map(({ id, username }) => id + username).join() ??
    null;
  useEffect(() => {
    if (!isGuest || linked === null) return;
    reload();
    if (linked && readGuestGamesCache().length === 0) void fetchGames();
  }, [fetchGames, isGuest, linked, reload]);

  const games: ListedGame[] | null = isGuest
    ? guest.games
    : (library.data?.games ?? null);
  return {
    /** Null while loading. */
    games,
    connections,
    loadError: isGuest ? null : library.error,
    reload: isGuest ? guest.reload : () => void library.refetch(),
    sync: () => (isGuest ? void fetchGames() : sync.mutate()),
    syncing: isGuest ? guest.fetching : sync.isPending,
    syncError: isGuest ? guest.error : (sync.error ?? failedSync),
  };
}
