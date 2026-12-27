// What the engine says about one position and the moves played in it, in winning chances.

import { Chess } from "chess.js";

import type { EvalLine } from "@/analysis/engine-adapter";
import { DEFAULT_ANALYSIS_DEPTH } from "@/analysis/worker-config";
import type { useEngine } from "@/app/analysis/use-engine";
import { winProb } from "@/engine/math/winprob";

type RunEngine = ReturnType<typeof useEngine>;

const MATE_CP = 100_000;
const TOP_MOVES = 3;

export interface JudgedMove {
  san: string;
  uci: string;
  /** Winning chances after the move, 0 to 1, for the side that played it. */
  chances: number;
  cp: number;
}

export interface PositionReading {
  best: JudgedMove;
  topMoves: JudgedMove[];
}

export interface PlayedMove {
  san: string;
  fenAfter: string;
}

/** The move from the game, and the move before it, which the board shows as the last one. */
export function findInGame(pgn: string, fen: string) {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    return { played: null, previous: null };
  }
  const moves = chess.history({ verbose: true });
  const index = moves.findIndex((move) => move.before === fen);
  const played = moves[index];
  const previous = moves[index - 1];
  return {
    played: played ? { san: played.san, fenAfter: played.after } : null,
    previous: previous ? ([previous.from, previous.to] as const) : null,
  };
}

function judge(san: string, uci: string, cp: number): JudgedMove {
  return { san, uci, cp, chances: winProb(cp) };
}

export async function readPosition(
  run: RunEngine,
  fen: string,
): Promise<PositionReading> {
  const lines = await run((engine) =>
    engine.analyzeLines(fen, {
      depth: DEFAULT_ANALYSIS_DEPTH,
      multiPv: TOP_MOVES,
    }),
  );
  const topMoves = lines.flatMap(({ pv: [uci], mate, scoreCp }) => {
    if (!uci) return [];
    const { san } = new Chess(fen).move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.slice(4) || undefined,
    });
    const cp = mate === null ? scoreCp : mate > 0 ? MATE_CP : -MATE_CP;
    return [judge(san, uci, cp)];
  });
  const [best] = topMoves;
  if (!best) throw new Error("The engine returned no move for this position.");
  return { best, topMoves };
}

/** The engine scores the position after the move for the opponent, so the sign turns. */
export function cpAfter(line: EvalLine | undefined): number {
  if (!line) return -MATE_CP;
  // Mate in 0 means the opponent is already checkmated.
  if (line.mate !== null) return line.mate <= 0 ? MATE_CP : -MATE_CP;
  return -line.scoreCp;
}

export async function judgeMove(
  run: RunEngine,
  move: { san: string; uci: string; fenAfter: string },
): Promise<JudgedMove> {
  const [line] = await run((engine) =>
    engine.analyzeLines(move.fenAfter, { depth: DEFAULT_ANALYSIS_DEPTH }),
  );
  return judge(move.san, move.uci, cpAfter(line));
}

/** Winning chances forgive a slower win. Centipawns only decide without that limit. */
export function isGoodEnough(
  move: JudgedMove,
  best: JudgedMove,
  limits: { maxAcceptableWinProbDrop: number; maxAcceptableCpLoss: number },
): boolean {
  return limits.maxAcceptableWinProbDrop > 0
    ? best.chances - move.chances <= limits.maxAcceptableWinProbDrop
    : best.cp - move.cp <= limits.maxAcceptableCpLoss;
}
