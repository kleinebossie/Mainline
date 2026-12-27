"use client";

import { InteractiveBoard } from "@/components/interactive-board";
import { Button } from "@/components/ui/button";
import {
  usePuzzleBoard,
  type PuzzleBoardPosition,
} from "@/components/use-puzzle-board";

/** From the open Lichess puzzle database, rated 1413. */
const PUZZLE: PuzzleBoardPosition = {
  id: "3Sl53",
  fen: "1r5k/6pp/2rN1b2/4p2Q/2q1P3/8/6PP/1R3R1K b - - 3 37",
  line: ["b8b1", "h5e8", "c4g8", "d6f7"],
  opensWithOpponent: true,
};
const SOURCE = "https://lichess.org/training/3Sl53";

/** A puzzle to play with before anyone types a username. */
export default function HeroPuzzle() {
  const puzzle = usePuzzleBoard({ position: PUZZLE });
  return (
    <div className="flex flex-col gap-3">
      <InteractiveBoard {...puzzle.board} id="landing-puzzle" />
      <div className="flex min-h-11 items-center justify-between gap-4 text-sm">
        <p aria-live="polite" className="font-medium text-ink">
          {puzzle.phase === "mistake"
            ? "Not that one. Look for checks."
            : puzzle.phase === "solved"
              ? "Smothered mate. Nowhere for the king to go."
              : puzzle.phase === "shown"
                ? "Queen sacrifice, then smothered mate."
                : "White to play. Mate in two."}
        </p>
        {puzzle.missed && !puzzle.settled ? (
          <Button variant="quiet" size="sm" onClick={puzzle.showSolution}>
            Show solution
          </Button>
        ) : (
          <a
            href={SOURCE}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 text-graphite underline underline-offset-4 hover:text-ink"
          >
            From Lichess
          </a>
        )}
      </div>
    </div>
  );
}
