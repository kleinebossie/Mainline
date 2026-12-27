"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { MomentTrainer } from "@/app/analysis/[gameId]/moment-trainer";
import type {
  GameReview,
  ReviewedGame,
} from "@/app/analysis/[gameId]/use-review";
import { useEngine } from "@/app/analysis/use-engine";
import { buttonVariants } from "@/components/ui/button";
import { formatGameDate } from "@/lib/format-game";
import { trackFunnelEvent } from "@/lib/telemetry";

export interface FoundMoment {
  game: ReviewedGame;
  moment: GameReview["moments"][number];
  /** Positions worth replaying in the whole game. */
  count: number;
  revealAfterMisses: number;
}

/** The most expensive move of a visitor's own game, to play again. */
export default function MomentReveal({
  game,
  moment,
  count,
  revealAfterMisses,
}: FoundMoment) {
  const router = useRouter();
  const runEngine = useEngine();
  // On a phone the form was below the fold, and the board now takes its place.
  useEffect(() => window.scrollTo({ top: 0 }), []);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-graphite">
        Your game against {game.opponent ?? "an opponent"}
        {game.playedAt && `, ${formatGameDate(game.playedAt, game.platform)}`}
      </p>
      <MomentTrainer
        moment={moment}
        pgn={game.pgn}
        revealAfterMisses={revealAfterMisses}
        runEngine={runEngine}
        nextLabel="Build my plan"
        boardClassName="mx-auto w-full max-w-[min(100%,calc(100dvh-20rem))] lg:max-w-[min(34rem,calc(100dvh-14rem))]"
        onNext={() => router.push("/onboarding")}
        onOutcome={({ correct }) =>
          trackFunnelEvent("own_mistake_replayed", { correct })
        }
      >
        {count > 1 && (
          <Link
            href={`/analysis/${encodeURIComponent(game.id)}`}
            className={buttonVariants({ variant: "outline", size: "lg" })}
          >
            Replay all {count} positions from this game
          </Link>
        )}
      </MomentTrainer>
    </div>
  );
}
