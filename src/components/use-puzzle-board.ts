"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";

import type { BoardMove, BoardVerdict } from "@/components/interactive-board";
import {
  drillToSolveState,
  puzzleToSolveState,
  type BoardOrientation,
} from "@/engine/interactive/puzzle";
import { stepSolve, type SolveState } from "@/engine/interactive/session";
import { systemClock } from "@/lib/clock";

const SETUP_MS = 500;
const REPLY_MS = 400;
const MISTAKE_MS = 1_000;
const REVEAL_MS = 700;

export interface PuzzleBoardPosition {
  id: string;
  fen: string;
  line: readonly string[];
  /** A catalog puzzle starts one move early, with the opponent's move. A drill does not. */
  opensWithOpponent: boolean;
}

/** `failed` only happens with `oneTry`. */
export type PuzzlePhase =
  | "watch"
  | "solve"
  | "mistake"
  | "solved"
  | "shown"
  | "failed";

interface View {
  fen: string;
  lastMove: readonly [string, string] | null;
  verdict: BoardVerdict | null;
}

const squaresOf = (uci: string) => [uci.slice(0, 2), uci.slice(2, 4)] as const;

function play(chess: Chess, move: string) {
  try {
    return chess.move(move);
  } catch {
    const [from, to] = squaresOf(move);
    return chess.move({ from, to, promotion: move.slice(4) || undefined });
  }
}

function startSquare(solve: SolveState): string | null {
  const next = solve.solutionLine[solve.cursor];
  if (!next) return null;
  try {
    return play(new Chess(solve.position), next).from;
  } catch {
    return null;
  }
}

/** One puzzle on a board: the opponent's moves, right and wrong answers, the solution. */
export function usePuzzleBoard({
  position,
  round = 0,
  oneTry = false,
  onMiss,
  onSettled,
}: {
  position: PuzzleBoardPosition;
  /** Change it to set up the same position again. */
  round?: number;
  /** The first wrong move ends the puzzle. */
  oneTry?: boolean;
  /** The first wrong move, or the solution shown before a right answer. */
  onMiss?: (solveTimeMs: number) => void;
  onSettled?: (result: { missed: boolean; solveTimeMs: number }) => void;
}) {
  const [phase, setPhase] = useState<PuzzlePhase>("watch");
  const [solve, setSolve] = useState<SolveState | null>(null);
  const [orientation, setOrientation] = useState<BoardOrientation>("white");
  const [missed, setMissed] = useState(false);
  const [view, setView] = useState<View>({
    fen: position.fen,
    lastMove: null,
    verdict: null,
  });

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const later = useCallback((ms: number, run: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(run, ms);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const { fen, opensWithOpponent } = position;
  const line = position.line.join(" ");
  useEffect(() => {
    const moves = line.split(" ");
    const setup = opensWithOpponent
      ? puzzleToSolveState(fen, line, systemClock.now())
      : drillToSolveState(fen, moves, systemClock.now());
    const opening = opensWithOpponent ? moves[0] : undefined;
    setOrientation(setup.orientation);
    setMissed(false);
    setPhase("watch");
    setView({ fen, lastMove: null, verdict: null });
    later(opening ? SETUP_MS : 0, () => {
      setSolve({ ...setup.solveState, startedMs: systemClock.now() });
      setView({
        fen: setup.solveState.position,
        lastMove: opening ? squaresOf(opening) : null,
        verdict: null,
      });
      setPhase("solve");
    });
  }, [fen, later, line, opensWithOpponent, position.id, round]);

  function miss(solveTimeMs: number) {
    if (missed) return;
    setMissed(true);
    onMiss?.(solveTimeMs);
  }

  function onMove(move: BoardMove) {
    if (!solve || phase !== "solve") return;
    const result = stepSolve(solve, { san: move.san, atMs: systemClock.now() });
    const played = [move.from, move.to] as const;
    setSolve(result.state);

    if (result.step === "wrong") {
      miss(result.solveMs);
      setView({
        fen: result.transientPosition ?? result.checkpointPosition,
        lastMove: null,
        verdict: { square: move.to, kind: "mistake" },
      });
      if (oneTry) {
        setPhase("failed");
        onSettled?.({ missed: true, solveTimeMs: result.solveMs });
        return;
      }
      setPhase("mistake");
      const { lastMove } = view;
      later(MISTAKE_MS, () => {
        setView({ fen: result.checkpointPosition, lastMove, verdict: null });
        setPhase("solve");
      });
      return;
    }

    const after = new Chess(solve.position);
    play(after, move.san);
    setView({
      fen: after.fen(),
      lastMove: played,
      verdict: { square: move.to, kind: "correct" },
    });
    if (result.step === "solved") {
      setPhase("solved");
      onSettled?.({ missed, solveTimeMs: result.solveMs });
      return;
    }

    // The opponent answers after a beat, so the reply is visible.
    setPhase("watch");
    later(REPLY_MS, () => {
      const reply = result.state.solutionLine[result.state.cursor - 1];
      const answered = reply ? play(after, reply) : null;
      setView({
        fen: result.state.position,
        lastMove: answered ? [answered.from, answered.to] : null,
        verdict: null,
      });
      setPhase("solve");
    });
  }

  function showSolution() {
    if (!solve) return;
    const solveTimeMs = systemClock.now() - solve.startedMs;
    miss(solveTimeMs);
    setPhase("watch");
    const chess = new Chess(solve.position);
    const rest = solve.solutionLine.slice(solve.cursor);
    const step = () => {
      const next = rest.shift();
      if (!next) {
        setPhase("shown");
        onSettled?.({ missed: true, solveTimeMs });
        return;
      }
      const made = play(chess, next);
      setView({
        fen: chess.fen(),
        lastMove: [made.from, made.to],
        verdict: null,
      });
      later(REVEAL_MS, step);
    };
    step();
  }

  return {
    phase,
    missed,
    settled: phase === "solved" || phase === "shown" || phase === "failed",
    side: orientation === "white" ? "White" : "Black",
    hintSquare:
      missed && phase === "solve" && solve ? startSquare(solve) : null,
    showSolution,
    board: {
      fen: view.fen,
      lastMove: view.lastMove,
      verdict: view.verdict,
      orientation,
      disabled: phase !== "solve",
      onMove,
    },
  };
}
