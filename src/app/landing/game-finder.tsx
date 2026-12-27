"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { useGuestReview } from "@/app/analysis/[gameId]/use-review";
import { useGameScan } from "@/app/analysis/use-game-scan";
import type { FoundMoment } from "@/app/landing/moment-reveal";
import { Button, buttonVariants } from "@/components/ui/button";
import { StatusMessage } from "@/components/ui/status-message";
import { resultLabel } from "@/lib/format-game";
import type { GuestCachedGame } from "@/lib/guest-games";

/** Enough to find a mistake in almost every account, short enough to wait for. */
const MAX_GAMES = 5;

/** Recent losses first. That is where the expensive moves are. */
function choose(games: readonly GuestCachedGame[]): GuestCachedGame[] {
  const recent = [...games]
    .filter((game) => game.color)
    .sort(
      (a, b) => Date.parse(b.playedAt ?? "0") - Date.parse(a.playedAt ?? "0"),
    )
    .slice(0, MAX_GAMES * 2);
  const lost = recent.filter((game) => game.result === "loss");
  return [...lost, ...recent.filter((game) => !lost.includes(game))].slice(
    0,
    MAX_GAMES,
  );
}

/** Reads recent games in this browser until one has a move worth replaying. */
export default function GameFinder({
  games,
  username,
  onFound,
  onReset,
}: {
  games: readonly GuestCachedGame[];
  username: string;
  onFound: (found: FoundMoment) => void;
  onReset: () => void;
}) {
  const [queue] = useState(() => choose(games));
  const [index, setIndex] = useState(0);
  const [outcome, setOutcome] = useState<"clean" | "failed" | null>(null);
  const { scan } = useGameScan();
  const readReview = useGuestReview();

  useEffect(() => {
    let left = false;
    void (async () => {
      let read = 0;
      for (const [position, game] of queue.entries()) {
        setIndex(position);
        try {
          if (!game.rawFeatures) await scan([game]);
          if (left) return;
          const loaded = await readReview(game.id);
          if (left) return;
          if (!loaded?.review) continue;
          read += 1;
          const { moments, revealAfterMisses } = loaded.review;
          const [worst] = [...moments].sort((a, b) => b.cpLoss - a.cpLoss);
          if (worst) {
            onFound({
              game: loaded.game,
              moment: worst,
              count: moments.length,
              revealAfterMisses,
            });
            return;
          }
        } catch {
          // The next game may still work.
        }
      }
      if (!left) setOutcome(read > 0 ? "clean" : "failed");
    })();
    return () => {
      left = true;
    };
  }, [onFound, queue, readReview, scan]);

  if (queue.length === 0 || outcome) {
    return (
      <div className="flex flex-col gap-4">
        <p className="leading-relaxed text-ink">
          {queue.length === 0
            ? `${username} has no recent public games to read.`
            : outcome === "clean"
              ? `No big mistakes in the last ${queue.length} games of ${username}. That is rare.`
              : "Stockfish could not read these games in this browser."}{" "}
          Your plan can start from a short level check instead.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/onboarding" className={buttonVariants({ size: "lg" })}>
            Build my plan
          </Link>
          <Button variant="quiet" size="lg" onClick={onReset}>
            Try another name
          </Button>
        </div>
      </div>
    );
  }
  const game = queue[index]!;
  return (
    <div className="flex flex-col gap-3">
      <StatusMessage tone="loading">
        Stockfish is reading game {index + 1} of {queue.length}
      </StatusMessage>
      <p className="text-sm leading-relaxed text-graphite">
        {resultLabel(game.result)} against {game.opponent ?? "an opponent"}.
        This runs on your device and takes up to a minute per game. The puzzle
        is yours in the meantime.
      </p>
      <Button
        variant="quiet"
        size="sm"
        className="self-start"
        onClick={onReset}
      >
        Cancel
      </Button>
    </div>
  );
}
