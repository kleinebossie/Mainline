"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Chess } from "chess.js";

import {
  findInGame,
  isGoodEnough,
  judgeMove,
  readPosition,
  type JudgedMove,
  type PositionReading,
} from "@/app/analysis/[gameId]/position-engine";
import type { GameReview } from "@/app/analysis/[gameId]/use-review";
import type { useEngine } from "@/app/analysis/use-engine";
import {
  TRAINER_BOARD_CLASS,
  TrainerLayout,
} from "@/app/train/[itemId]/trainer-layout";
import {
  InteractiveBoard,
  type BoardMove,
  type BoardVerdict,
} from "@/components/interactive-board";
import { Button } from "@/components/ui/button";
import { StatusMessage } from "@/components/ui/status-message";

const TAKE_BACK_MS = 1_200;

type Phase = "reading" | "solve" | "checking" | "solved" | "shown" | "failed";

export interface MomentOutcome {
  correct: boolean;
  bestUci: string;
}

const percent = (chances: number) => `${Math.round(chances * 100)}%`;
const squaresOf = (uci: string) => [uci.slice(0, 2), uci.slice(2, 4)] as const;

/** One position from the game. The player looks for a better move than the one they chose. */
export function MomentTrainer({
  moment,
  pgn,
  revealAfterMisses,
  runEngine,
  nextLabel,
  boardClassName = TRAINER_BOARD_CLASS,
  onOutcome,
  onNext,
  children,
}: {
  moment: GameReview["moments"][number];
  pgn: string;
  revealAfterMisses: number;
  runEngine: ReturnType<typeof useEngine>;
  nextLabel: string;
  boardClassName?: string;
  /** Not called when the engine cannot read the position. */
  onOutcome: (outcome: MomentOutcome) => void;
  onNext: () => void;
  /** Shown under the button once the position is settled. */
  children?: ReactNode;
}) {
  const { fen } = moment;
  const { played, previous } = useMemo(() => findInGame(pgn, fen), [fen, pgn]);
  const side = fen.split(" ")[1] === "b" ? "black" : "white";

  const [phase, setPhase] = useState<Phase>("reading");
  const [reading, setReading] = useState<PositionReading | null>(null);
  const [gameMove, setGameMove] = useState<JudgedMove | null>(null);
  const [last, setLast] = useState<JudgedMove | null>(null);
  const [misses, setMisses] = useState(0);
  const [view, setView] = useState<{
    fen: string;
    lastMove: readonly [string, string] | null;
    verdict: BoardVerdict | null;
  }>({ fen, lastMove: previous, verdict: null });

  const read = useCallback(async () => {
    setPhase("reading");
    try {
      const found = await readPosition(runEngine, fen);
      const inGame =
        played && (await judgeMove(runEngine, { ...played, uci: "" }));
      return { found, inGame };
    } catch {
      return null;
    }
  }, [fen, played, runEngine]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let left = false;
    void read().then((result) => {
      if (left) return;
      if (!result) {
        setPhase("failed");
        return;
      }
      setReading(result.found);
      setGameMove(result.inGame);
      setPhase("solve");
    });
    return () => {
      left = true;
    };
  }, [attempt, read]);

  useEffect(() => {
    if (!view.verdict || view.verdict.kind !== "mistake") return;
    const timer = setTimeout(
      () => setView({ fen, lastMove: previous, verdict: null }),
      TAKE_BACK_MS,
    );
    return () => clearTimeout(timer);
  }, [fen, previous, view.verdict]);

  async function onMove(move: BoardMove) {
    if (phase !== "solve" || !reading) return;
    const after = new Chess(fen);
    after.move(move.san);
    const lastMove = [move.from, move.to] as const;
    setView({ fen: after.fen(), lastMove, verdict: null });
    setPhase("checking");
    let judged: JudgedMove;
    try {
      judged = await judgeMove(runEngine, { ...move, fenAfter: after.fen() });
    } catch {
      setView({ fen, lastMove: previous, verdict: null });
      setPhase("failed");
      return;
    }
    const good = isGoodEnough(judged, reading.best, moment);
    setLast(judged);
    setView({
      fen: after.fen(),
      lastMove,
      verdict: { square: move.to, kind: good ? "correct" : "mistake" },
    });
    if (good) {
      setPhase("solved");
      onOutcome({ correct: true, bestUci: reading.best.uci });
    } else {
      setMisses((count) => count + 1);
      setPhase("solve");
    }
  }

  function showAnswer() {
    if (!reading) return;
    const { best } = reading;
    const after = new Chess(fen);
    after.move(best.san);
    setView({
      fen: after.fen(),
      lastMove: squaresOf(best.uci),
      verdict: null,
    });
    setPhase("shown");
    onOutcome({ correct: false, bestUci: best.uci });
  }

  const settled = phase === "solved" || phase === "shown";
  const takingBack = view.verdict?.kind === "mistake";
  const inGame = gameMove && reading && (
    <>
      In the game, {gameMove.san} took your winning chances from{" "}
      {percent(reading.best.chances)} to {percent(gameMove.chances)}.
    </>
  );

  return (
    <TrainerLayout
      board={
        <InteractiveBoard
          {...view}
          orientation={side}
          disabled={phase !== "solve" || takingBack}
          onMove={(move) => void onMove(move)}
          className={boardClassName}
        />
      }
    >
      <div aria-live="polite" className="flex min-h-[6rem] flex-col gap-1">
        <h1 className="font-serif text-2xl font-semibold text-ink">
          {phase === "solved"
            ? `${last?.san} is better`
            : phase === "shown"
              ? `The engine plays ${reading?.best.san}`
              : phase === "failed"
                ? "This position could not be checked"
                : last && phase === "solve"
                  ? `${last.san} is not enough`
                  : `Find a better move than ${played?.san ?? "yours"}`}
        </h1>
        <div className="text-sm leading-relaxed text-graphite">
          {phase === "reading" ? (
            <StatusMessage tone="loading">Reading the position…</StatusMessage>
          ) : phase === "checking" ? (
            <StatusMessage tone="loading">Checking your move…</StatusMessage>
          ) : phase === "failed" ? (
            <p>The engine stopped. Try again, or skip this position.</p>
          ) : settled ? (
            <p>{inGame}</p>
          ) : last && reading ? (
            <p>
              It takes your winning chances from {percent(reading.best.chances)}{" "}
              to {percent(last.chances)}. Try another move.
            </p>
          ) : (
            <p>You are {side}. More than one move can be right.</p>
          )}
        </div>
      </div>

      {settled && reading && (
        <table className="w-full text-sm">
          <caption className="pb-1 text-left text-graphite">
            Best moves and your winning chances
          </caption>
          <tbody>
            {reading.topMoves.map((move) => (
              <tr key={move.uci} className="border-t border-line">
                <th scope="row" className="py-2 text-left font-medium text-ink">
                  {move.san}
                </th>
                <td className="py-2 text-right tabular-nums text-graphite">
                  {percent(move.chances)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {settled ? (
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={onNext} autoFocus>
            {nextLabel}
          </Button>
          {children}
        </div>
      ) : phase === "failed" ? (
        <div className="flex flex-col gap-2">
          <Button
            onClick={() =>
              reading ? setPhase("solve") : setAttempt(attempt + 1)
            }
          >
            Try again
          </Button>
          <Button variant="quiet" onClick={onNext}>
            Skip this position
          </Button>
        </div>
      ) : (
        misses >= revealAfterMisses && (
          <Button
            variant="outline"
            disabled={phase !== "solve"}
            onClick={showAnswer}
          >
            Show the answer
          </Button>
        )
      )}
    </TrainerLayout>
  );
}
