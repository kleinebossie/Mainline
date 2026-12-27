"use client";

import { useEffect, useMemo, useState } from "react";

import {
  SaveNotice,
  TRAINER_BOARD_CLASS,
  TrainerLayout,
} from "@/app/train/[itemId]/trainer-layout";
import type {
  TrainingBlock,
  TrainingPosition,
  TrainingSource,
} from "@/app/train/[itemId]/use-training-block";
import { InteractiveBoard } from "@/components/interactive-board";
import { Button } from "@/components/ui/button";
import { usePuzzleBoard } from "@/components/use-puzzle-board";
import { humanizeTheme } from "@/integrations/puzzles/themes";
import { systemClock } from "@/lib/clock";

interface Round {
  position: TrainingPosition;
  /** A missed position, met again at the end of the block. It is not scored twice. */
  redo: boolean;
}

export interface Tally {
  correct: number;
  total: number;
}

export function PuzzleTrainer({
  block,
  source,
  onProgress,
  onFinish,
}: {
  block: TrainingBlock;
  source: Pick<TrainingSource, "record" | "saving" | "retrySave">;
  onProgress: (label: string) => void;
  onFinish: (tally: Tally) => void;
}) {
  const [rounds, setRounds] = useState<Round[]>(() =>
    block.solvables.map((position) => ({ position, redo: false })),
  );
  const [index, setIndex] = useState(0);
  const round = rounds[index]!;
  const { position, redo } = round;
  const firstPass = block.solvables.length;

  const [correct, setCorrect] = useState(0);
  const [timeUp, setTimeUp] = useState(false);

  // The clock never interrupts a position. It only changes what the next button offers.
  const [deadline] = useState(() =>
    block.item.estMinutes
      ? systemClock.now() + block.item.estMinutes * 60_000
      : null,
  );

  useEffect(() => {
    onProgress(
      redo
        ? `Redo ${index - firstPass + 1} of ${rounds.length - firstPass}`
        : `${block.attemptedCount + index + 1} of ${block.attemptedCount + firstPass}`,
    );
  }, [block.attemptedCount, firstPass, index, onProgress, redo, rounds.length]);

  const puzzle = useMemo(
    () => ({
      ...position,
      opensWithOpponent: position.kind !== "blunder_drill",
    }),
    [position],
  );
  const { board, phase, missed, settled, side, hintSquare, showSolution } =
    usePuzzleBoard({
      position: puzzle,
      round: index,
      onMiss: (solveTimeMs) => {
        if (redo) return;
        source.record(position, { correct: false, solveTimeMs });
        setRounds((current) => [...current, { position, redo: true }]);
      },
      onSettled: (result) => {
        if (!result.missed && !redo) {
          setCorrect((count) => count + 1);
          source.record(position, {
            correct: true,
            solveTimeMs: result.solveTimeMs,
          });
        }
        if (deadline !== null && systemClock.now() >= deadline) setTimeUp(true);
      },
    });

  const isLast = index + 1 >= rounds.length;
  const finish = () =>
    onFinish({ correct, total: Math.min(index + 1, firstPass) });
  const next = () => (isLast ? finish() : setIndex(index + 1));

  const { hint } = block.redoFlow;
  const themes = position.themes.map(humanizeTheme).slice(0, 3).join(", ");
  const highlighted =
    hint.mode === "solution-start-square" && hintSquare ? [hintSquare] : [];

  return (
    <TrainerLayout
      board={
        <InteractiveBoard
          {...board}
          highlightedSquares={highlighted}
          showLegalMoveDots={block.affordances.showLegalMoveDots}
          allowArrows={block.affordances.allowArrows}
          allowHover={block.affordances.allowHover}
          className={TRAINER_BOARD_CLASS}
        />
      }
    >
      <SaveNotice source={source} />
      <div aria-live="polite" className="flex min-h-[4.5rem] flex-col gap-1">
        <h1 className="font-serif text-2xl font-semibold text-ink">
          {phase === "solved"
            ? "Solved"
            : phase === "shown"
              ? "That was the solution"
              : phase === "mistake"
                ? "Not that move"
                : `${side} to move`}
        </h1>
        <p className="text-sm leading-relaxed text-graphite">
          {settled
            ? [themes, position.rating && `rated ${position.rating}`]
                .filter(Boolean)
                .join(" · ")
            : missed
              ? `${hint.copy}${hint.includeMotifNames && themes ? ` Look for: ${themes}.` : ""}`
              : position.kind === "blunder_drill"
                ? "This is from one of your games. Find the move you missed."
                : redo
                  ? "You missed this one earlier. Try it again."
                  : "Find the best move."}
        </p>
      </div>

      {settled && timeUp && !isLast ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-graphite">
            The {Math.round(block.item.estMinutes ?? 0)} minutes for this block
            are over.
          </p>
          <Button size="lg" onClick={finish} autoFocus>
            Finish block
          </Button>
          <Button variant="quiet" onClick={next}>
            Keep going
          </Button>
        </div>
      ) : settled ? (
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={next} autoFocus>
            {isLast ? "Finish block" : "Next"}
          </Button>
          {position.kind === "puzzle" && (
            <a
              href={`https://lichess.org/training/${position.id}`}
              target="_blank"
              rel="noreferrer"
              className="self-center p-2 text-sm text-graphite underline-offset-4 hover:text-ink hover:underline"
            >
              Open on Lichess
            </a>
          )}
        </div>
      ) : (
        <Button
          variant="outline"
          onClick={showSolution}
          disabled={phase !== "solve"}
        >
          Show solution
        </Button>
      )}
    </TrainerLayout>
  );
}
