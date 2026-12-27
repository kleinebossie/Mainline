"use client";

// An endgame has no fixed line. The player plays it out against Stockfish in the browser,
// and the final position is judged against the objective.

import { useCallback, useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";

import {
  SaveNotice,
  TRAINER_BOARD_CLASS,
  TrainerLayout,
} from "@/app/train/[itemId]/trainer-layout";
import type { Tally } from "@/app/train/[itemId]/puzzle-trainer";
import type {
  TrainingBlock,
  TrainingSource,
} from "@/app/train/[itemId]/use-training-block";
import {
  InteractiveBoard,
  type BoardMove,
} from "@/components/interactive-board";
import { Button } from "@/components/ui/button";
import { StatusMessage } from "@/components/ui/status-message";
import { createEnginePlay } from "@/engine/interactive/engine-play";
import {
  classifyTerminal,
  endgameOrientation,
  endgamePlayerColor,
  scoreEndgame,
  type EndgameOutcome,
  type EndgameScore,
} from "@/engine/interactive/endgame";
import { systemClock } from "@/lib/clock";

// Infrastructure limits: a fast reply and an end to aimless games. Not methodology.
const ENGINE_DEPTH = 12;
const MOVE_CAP_PLIES = 80;

type Engine = import("@/analysis").StockfishAnalysisEngine;

/** One worker for the whole block. A failed worker is replaced on the next request. */
function useLocalEngine() {
  const engineRef = useRef<Engine | null>(null);
  useEffect(
    () => () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    },
    [],
  );
  return useCallback(async (fen: string) => {
    try {
      if (!engineRef.current) {
        const { SINGLE_THREAD_PLAN, StockfishAnalysisEngine } =
          await import("@/analysis");
        const engine = new StockfishAnalysisEngine(SINGLE_THREAD_PLAN);
        engineRef.current = engine;
        await engine.init();
      }
      return await createEnginePlay(
        engineRef.current,
        systemClock,
      ).getOpponentMove(fen, { depth: ENGINE_DEPTH });
    } catch (error) {
      engineRef.current?.dispose();
      engineRef.current = null;
      throw error;
    }
  }, []);
}

export function EndgameTrainer({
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
  const [index, setIndex] = useState(0);
  const position = block.solvables[index]!;
  const objective = position.objective ?? "win";
  const orientation = endgameOrientation(position.fen);
  const askEngine = useLocalEngine();

  const [fen, setFen] = useState(position.fen);
  const [lastMove, setLastMove] = useState<readonly [string, string] | null>(
    null,
  );
  const [thinking, setThinking] = useState(false);
  const [engineFailed, setEngineFailed] = useState(false);
  const [score, setScore] = useState<EndgameScore | null>(null);
  const [correct, setCorrect] = useState(0);
  const plies = useRef(0);
  const startedMs = useRef(systemClock.now());
  /** Only the first try at a position counts. */
  const recorded = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    onProgress(
      `${block.attemptedCount + index + 1} of ${block.attemptedCount + block.solvables.length}`,
    );
  }, [block.attemptedCount, block.solvables.length, index, onProgress]);

  function restart(startFen: string) {
    setFen(startFen);
    setLastMove(null);
    setEngineFailed(false);
    setScore(null);
    plies.current = 0;
    startedMs.current = systemClock.now();
  }

  function finishPosition(outcome: EndgameOutcome) {
    const judged = scoreEndgame(outcome, objective);
    setScore(judged);
    if (recorded.current) return;
    recorded.current = true;
    if (judged.correct) setCorrect((count) => count + 1);
    source.record(position, {
      correct: judged.correct,
      solveTimeMs: Math.max(0, systemClock.now() - startedMs.current),
    });
  }

  /** True when this position ended the drill. */
  function ended(chess: Chess): boolean {
    plies.current += 1;
    if (chess.isGameOver()) {
      finishPosition(
        classifyTerminal(chess.fen(), endgamePlayerColor(position.fen)),
      );
      return true;
    }
    if (plies.current >= MOVE_CAP_PLIES) {
      finishPosition("unresolved");
      return true;
    }
    return false;
  }

  async function reply(from: string) {
    setThinking(true);
    setEngineFailed(false);
    try {
      const { san } = await askEngine(from);
      if (!mounted.current) return;
      const chess = new Chess(from);
      const made = chess.move(san);
      setFen(chess.fen());
      setLastMove([made.from, made.to]);
      ended(chess);
    } catch {
      if (mounted.current) setEngineFailed(true);
    } finally {
      if (mounted.current) setThinking(false);
    }
  }

  function handleMove(move: BoardMove) {
    if (thinking || score || engineFailed) return;
    const chess = new Chess(fen);
    chess.move(move.san);
    setFen(chess.fen());
    setLastMove([move.from, move.to]);
    if (!ended(chess)) void reply(chess.fen());
  }

  const isLast = index + 1 >= block.solvables.length;
  function next() {
    if (isLast) {
      onFinish({ correct, total: block.solvables.length });
      return;
    }
    recorded.current = false;
    setIndex(index + 1);
    restart(block.solvables[index + 1]!.fen);
  }

  return (
    <TrainerLayout
      board={
        <InteractiveBoard
          fen={fen}
          onMove={handleMove}
          orientation={orientation}
          disabled={thinking || score !== null || engineFailed}
          lastMove={lastMove}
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
          {score
            ? score.correct
              ? "You did it"
              : "Not this time"
            : (position.label ?? "Endgame")}
        </h1>
        <p className="text-sm leading-relaxed text-graphite">
          {score
            ? score.reason
            : `You play ${orientation}. ${objective === "win" ? "Win it: play on until checkmate." : "Hold the draw."}`}
        </p>
        {!score && (
          <p className="text-sm text-graphite">
            {thinking ? "Stockfish is thinking…" : "Your move"}
          </p>
        )}
      </div>

      {engineFailed && (
        <StatusMessage tone="error" heading="The engine did not answer">
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => void reply(fen)}
          >
            Ask again
          </Button>
        </StatusMessage>
      )}

      {score ? (
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={next} autoFocus>
            {isLast ? "Finish block" : "Next"}
          </Button>
          {!score.correct && (
            <Button variant="quiet" onClick={() => restart(position.fen)}>
              Try this one again
            </Button>
          )}
        </div>
      ) : (
        <Button
          variant="outline"
          onClick={() => finishPosition("unresolved")}
          disabled={thinking}
        >
          Give up
        </Button>
      )}
    </TrainerLayout>
  );
}
