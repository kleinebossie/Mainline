// Names the tactic behind a best move from board geometry alone. Pure and deterministic
// (L2). It says "other" when no name clearly fits: a wrong label is worse than none.

import { Chess, type PieceSymbol, type Square } from "chess.js";

export type TacticalMotif =
  | "backRankMate"
  | "mate"
  | "hangingPiece"
  | "fork"
  | "skewer"
  | "pin"
  | "other";

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const DIAGONALS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
] as const;
const STRAIGHTS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;
const LINES: Partial<
  Record<PieceSymbol, readonly (readonly [number, number])[]>
> = {
  b: DIAGONALS,
  r: STRAIGHTS,
  q: [...DIAGONALS, ...STRAIGHTS],
};

export function detectTacticalMotif(
  fen: string,
  bestMoveUci: string,
): TacticalMotif {
  const before = new Chess(fen);
  const after = new Chess(fen);
  let move;
  try {
    move = after.move({
      from: bestMoveUci.slice(0, 2),
      to: bestMoveUci.slice(2, 4),
      promotion: bestMoveUci[4],
    });
  } catch {
    return "other";
  }
  const us = move.color;
  const them = us === "w" ? "b" : "w";
  const value = PIECE_VALUES[move.promotion ?? move.piece];

  if (after.isCheckmate()) {
    const homeRank = them === "w" ? "1" : "8";
    const king = after
      .board()
      .flat()
      .find((cell) => cell?.type === "k" && cell.color === them);
    const alongBackRank =
      (move.piece === "r" || move.piece === "q") &&
      move.to.endsWith(homeRank) &&
      king?.square.endsWith(homeRank);
    return alongBackRank ? "backRankMate" : "mate";
  }

  if (move.captured) {
    const gain = PIECE_VALUES[move.captured];
    const free = before.attackers(move.to, them).length === 0;
    if (gain >= 3 && (free || gain > value)) return "hangingPiece";
  }

  // The moved piece must survive, or the threats behind it mean nothing.
  const lost =
    after.isAttacked(move.to, them) &&
    (!after.isAttacked(move.to, us) ||
      after
        .attackers(move.to, them)
        .some((square) => PIECE_VALUES[after.get(square)!.type] < value));
  if (lost) return "other";

  const targets = after
    .board()
    .flat()
    .filter(
      (cell) =>
        cell !== null &&
        cell.color === them &&
        cell.type !== "p" &&
        after.attackers(cell.square, us).includes(move.to) &&
        (PIECE_VALUES[cell.type] > value ||
          !after.isAttacked(cell.square, them)),
    );
  if (targets.length >= 2) return "fork";

  const directions = LINES[move.promotion ?? move.piece] ?? [];
  for (const direction of directions) {
    const [front, rear] = enemiesOnLine(after, move.to, direction, them);
    if (!front || !rear || front === "p" || rear === "p") continue;
    if (PIECE_VALUES[front] > PIECE_VALUES[rear] && PIECE_VALUES[front] > value)
      return "skewer";
    if (rear === "k" || (rear === "q" && front !== "q" && value < 9))
      return "pin";
  }
  return "other";
}

/** The first two pieces on a line from `from`, when both belong to `color`. */
function enemiesOnLine(
  chess: Chess,
  from: Square,
  [rankStep, fileStep]: readonly [number, number],
  color: "w" | "b",
): PieceSymbol[] {
  const found: PieceSymbol[] = [];
  let file = from.charCodeAt(0) + fileStep;
  let rank = Number(from[1]) + rankStep;
  while (file >= 97 && file <= 104 && rank >= 1 && rank <= 8) {
    const piece = chess.get(`${String.fromCharCode(file)}${rank}` as Square);
    if (piece) {
      if (piece.color !== color) return [];
      found.push(piece.type);
      if (found.length === 2) return found;
    }
    file += fileStep;
    rank += rankStep;
  }
  return [];
}
