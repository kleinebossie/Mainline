"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useGameScan } from "@/app/analysis/use-game-scan";
import { useViewer } from "@/components/viewer";
import { platformGameUrl } from "@/integrations/catalog";
import { readGuestGamesCache } from "@/lib/guest-games";
import {
  getGuestSession,
  guestLinkedRating,
  recordGuestActivityEvent,
} from "@/lib/guest-session";
import { rawGameFeaturesSchema } from "@/lib/raw-features";
import { trpc, type RouterOutputs } from "@/lib/trpc/react";
import type { GameReview } from "@/server/game-review";

export type { GameReview };
export type ReviewedGame = Pick<
  RouterOutputs["analysis"]["session"]["game"],
  | "id"
  | "pgn"
  | "playedAt"
  | "result"
  | "color"
  | "platform"
  | "opponent"
  | "url"
>;

export interface ReviewResult {
  reflectionNote: string;
  outcomes: { ply: number; correct: boolean; bestUci?: string }[];
  durationSeconds: number;
}

type State =
  | { status: "loading" }
  | { status: "scanning"; game: ReviewedGame }
  | { status: "ready"; game: ReviewedGame; review: GameReview }
  | { status: "error"; error: unknown };

interface LoadedGame {
  game: ReviewedGame;
  /** Null until the game has been scanned. */
  review: GameReview | null;
}

/** Reads one game from this browser and lets the server choose the positions. */
export function useGuestReview() {
  const { mutateAsync: describe } = trpc.guest.review.useMutation();
  return useCallback(
    async (gameId: string): Promise<LoadedGame | null> => {
      const cached = readGuestGamesCache().find((game) => game.id === gameId);
      if (!cached) return null;
      const { color } = cached;
      const game = {
        id: cached.id,
        pgn: cached.pgn,
        playedAt: cached.playedAt ? new Date(cached.playedAt) : null,
        result: cached.result,
        color: color === "w" || color === "b" ? color : null,
        platform: cached.platform,
        opponent: cached.opponent ?? null,
        url: platformGameUrl(cached.platform, cached.id),
      } as const;
      // A scan from an older version may not fit any more. It is made again.
      const features = rawGameFeaturesSchema.safeParse(cached.rawFeatures);
      if (!features.success) return { game, review: null };
      const session = getGuestSession();
      return {
        game,
        review: await describe({
          id: game.id,
          pgn: game.pgn,
          playedAt: game.playedAt,
          result: game.result,
          color: game.color,
          rawFeatures: features.data,
          playingRating:
            cached.userRatingAtGame ??
            guestLinkedRating(session) ??
            session.baseline?.tacticalRatingEstimate ??
            null,
        }),
      };
    },
    [describe],
  );
}

/** One game with its review. A game without a scan is scanned here first. */
export function useReview(gameId: string) {
  const { isGuest } = useViewer();
  const { scan } = useGameScan();
  const utils = trpc.useUtils();
  const readForGuest = useGuestReview();
  const { mutateAsync: saveForAccount } =
    trpc.analysis.saveSession.useMutation();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  const read = useCallback(async (): Promise<LoadedGame | null> => {
    if (!isGuest) {
      return utils.analysis.session.fetch({ gameId }, { staleTime: 0 });
    }
    return readForGuest(gameId);
  }, [gameId, isGuest, readForGuest, utils]);

  useEffect(() => {
    let left = false;
    const show = (next: State) => {
      if (!left) setState(next);
    };
    void (async () => {
      show({ status: "loading" });
      try {
        let loaded = await read();
        if (loaded && !loaded.review) {
          show({ status: "scanning", game: loaded.game });
          await scan([loaded.game]);
          if (left) return;
          loaded = await read();
        }
        if (!loaded?.review) {
          show({ status: "error", error: null });
          return;
        }
        show({ status: "ready", game: loaded.game, review: loaded.review });
      } catch (error) {
        show({ status: "error", error });
      }
    })();
    return () => {
      left = true;
    };
  }, [attempt, read, scan]);

  // The same id for every try, so a save that did arrive is not counted twice.
  const requestId = useRef<string | null>(null);
  const save = useCallback(
    async (result: ReviewResult): Promise<{ scheduledCount: number }> => {
      if (isGuest) {
        recordGuestActivityEvent({
          type: "game_analysed",
          payload: { gameId, ...result },
        });
        return { scheduledCount: 0 };
      }
      requestId.current ??= crypto.randomUUID();
      const saved = await saveForAccount({
        gameId,
        requestId: requestId.current,
        ...result,
      });
      void utils.program.invalidate();
      void utils.tracker.invalidate();
      return saved;
    },
    [gameId, isGuest, saveForAccount, utils],
  );

  return {
    state,
    isGuest,
    retry: () => setAttempt((count) => count + 1),
    save,
  };
}
