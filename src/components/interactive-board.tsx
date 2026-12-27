"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Chess, type Square } from "chess.js";
import { Chessboard } from "react-chessboard";
import { cn } from "@/lib/utils";

// Controlled board: the parent owns the FEN; this component derives legal moves and notation.

const LIGHT_SQUARE = "var(--board-light, #E7ECE4)";
const DARK_SQUARE = "var(--board-dark, #7B9B8A)";
const SELECT_FILL = "rgba(111, 138, 125, 0.45)";
const SELECT_RING = "inset 0 0 0 3px rgba(47, 64, 57, 0.85)";
const HINT_FILL = "rgba(214, 158, 46, 0.5)";
const LAST_MOVE_FILL = "var(--board-highlight, rgba(46, 107, 80, 0.26))";
const DEST_DOT =
  "radial-gradient(circle, var(--board-mark) 17%, transparent 19%)";
const CAPTURE_RING = "inset 0 0 0 4px var(--board-mark)";
const HOVER_RING = "inset 0 0 0 3px rgba(111, 138, 125, 0.6)";
const CHECK_FILL =
  "radial-gradient(circle, rgba(176, 58, 46, 0.85) 0%, rgba(176, 58, 46, 0.3) 50%, transparent 72%)";

export interface BoardMove {
  from: string;
  to: string;
  promotion?: string;
  san: string;
  uci: string;
}

/** A verdict on one square: a tint plus the annotation glyph, so color is never alone. */
export interface BoardVerdict {
  square: string;
  kind: "correct" | "mistake";
}

export interface InteractiveBoardProps {
  fen: string;
  onMove?: (move: BoardMove) => void;
  orientation?: "white" | "black";
  disabled?: boolean;
  highlightedSquares?: string[];
  /** The squares of the last move played on the board. */
  lastMove?: readonly [string, string] | null;
  verdict?: BoardVerdict | null;
  className?: string;
  id?: string;
  showLegalMoveDots?: boolean;
  allowArrows?: boolean;
  allowHover?: boolean;
}

export function InteractiveBoard({
  fen,
  onMove,
  orientation = "white",
  disabled = false,
  highlightedSquares = [],
  lastMove = null,
  verdict = null,
  className,
  id = "interactive-board",
  showLegalMoveDots = true,
  allowArrows = true,
  allowHover = true,
}: InteractiveBoardProps) {
  // Keep legality and SAN derivation synchronized with the controlled FEN.
  const game = useMemo(() => new Chess(fen), [fen]);
  const turn = game.turn();

  const [selected, setSelected] = useState<Square | null>(null);
  const [hovered, setHovered] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{
    from: string;
    to: string;
  } | null>(null);
  // react-chessboard measures the DOM to size itself; only mount it on the client to
  // avoid SSR/hydration mismatches. The aspect-square wrapper reserves the space meanwhile.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Reset transient UI whenever the position changes (new puzzle, accepted move, reset).
  useEffect(() => {
    setSelected(null);
    setHovered(null);
    setPromotion(null);
  }, [fen]);

  const legalDests = useMemo(() => {
    if (!selected) return [] as string[];
    try {
      return game
        .moves({ square: selected, verbose: true })
        .map((m) => m.to as string);
    } catch {
      return [];
    }
  }, [game, selected]);

  // Try moves on a clone; the parent decides whether to advance the controlled FEN.
  const attemptMove = useCallback(
    (from: string, to: string, piece?: PromotionPiece): boolean => {
      if (disabled) return false;
      const probe = new Chess(fen);
      let legal;
      try {
        legal = probe
          .moves({ square: from as Square, verbose: true })
          .find((m) => m.to === to);
      } catch {
        legal = undefined;
      }
      if (!legal) return false;
      if (legal.promotion && !piece) {
        setPromotion({ from, to });
        return false;
      }
      let made;
      try {
        made = probe.move({ from, to, promotion: piece });
      } catch {
        return false;
      }
      setSelected(null);
      setPromotion(null);
      onMove?.({
        from,
        to,
        promotion: made.promotion,
        san: made.san,
        uci: made.from + made.to + (made.promotion ?? ""),
      });
      return true;
    },
    [disabled, fen, onMove],
  );

  const ownPieceAt = useCallback(
    (square: string): boolean => {
      const p = game.get(square as Square);
      return !!p && p.color === turn;
    },
    [game, turn],
  );

  const handleSquareClick = useCallback(
    ({ square }: { square: string }) => {
      if (disabled) return;
      if (selected) {
        if (square === selected) {
          setSelected(null);
          return;
        }
        if (legalDests.includes(square)) {
          attemptMove(selected, square);
          return;
        }
      }
      setSelected(ownPieceAt(square) ? (square as Square) : null);
    },
    [disabled, selected, legalDests, attemptMove, ownPieceAt],
  );

  const handlePieceDrop = useCallback(
    ({
      sourceSquare,
      targetSquare,
    }: {
      sourceSquare: string;
      targetSquare: string | null;
    }): boolean => {
      if (!targetSquare) return false;
      attemptMove(sourceSquare, targetSquare);
      // Always false: the board is controlled by `fen`, so it re-renders to whatever
      // stable or transient position the parent decides.
      return false;
    },
    [attemptMove],
  );

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    for (const sq of lastMove ?? [])
      styles[sq] = { background: LAST_MOVE_FILL };
    if (verdict) {
      styles[verdict.square] = {
        background: `var(--board-${verdict.kind})`,
      };
    }
    for (const sq of highlightedSquares) styles[sq] = { background: HINT_FILL };

    if (allowHover && hovered && !selected && ownPieceAt(hovered)) {
      styles[hovered] = { ...styles[hovered], boxShadow: HOVER_RING };
    }

    if (showLegalMoveDots) {
      for (const dest of legalDests) {
        const capture = !!game.get(dest as Square);
        styles[dest] = {
          ...styles[dest],
          background: capture ? undefined : DEST_DOT,
          boxShadow: capture ? CAPTURE_RING : styles[dest]?.boxShadow,
        };
      }
    }

    if (selected) {
      styles[selected] = {
        ...styles[selected],
        background: SELECT_FILL,
        boxShadow: SELECT_RING,
      };
    }

    if (game.inCheck()) {
      const king = findKing(game, turn);
      if (king) styles[king] = { ...styles[king], background: CHECK_FILL };
    }
    return styles;
  }, [
    highlightedSquares,
    lastMove,
    verdict,
    allowHover,
    hovered,
    selected,
    ownPieceAt,
    showLegalMoveDots,
    legalDests,
    game,
    turn,
  ]);

  const options = useMemo(
    () => ({
      id,
      position: fen,
      boardOrientation: orientation,
      allowDragging: !disabled,
      allowDrawingArrows: allowArrows && !disabled,
      showAnimations: true,
      animationDurationInMs: 180,
      darkSquareNotationStyle: { color: LIGHT_SQUARE },
      lightSquareNotationStyle: { color: DARK_SQUARE },
      darkSquareStyle: { backgroundColor: DARK_SQUARE },
      lightSquareStyle: { backgroundColor: LIGHT_SQUARE },
      boardStyle: {
        borderRadius: "0.5rem",
        boxShadow: "0 1px 0 rgba(0,0,0,0.04)",
      },
      squareStyles,
      onSquareClick: handleSquareClick,
      onPieceDrop: handlePieceDrop,
      canDragPiece: ({ piece }: { piece: { pieceType: string } }) =>
        !disabled && piece.pieceType[0] === turn,
      onMouseOverSquare: allowHover
        ? ({ square }: { square: string }) => setHovered(square as Square)
        : undefined,
      onMouseOutSquare: allowHover ? () => setHovered(null) : undefined,
    }),
    [
      id,
      fen,
      orientation,
      disabled,
      allowArrows,
      allowHover,
      squareStyles,
      handleSquareClick,
      handlePieceDrop,
      turn,
    ],
  );

  return (
    <div
      className={cn(
        "relative aspect-square w-full max-w-[32rem] select-none overflow-hidden rounded-lg",
        className,
      )}
    >
      {mounted ? (
        <Chessboard options={options} />
      ) : (
        <div className="h-full w-full rounded-lg border border-line bg-paper/40" />
      )}
      {verdict && <VerdictBadge verdict={verdict} orientation={orientation} />}
      {promotion && (
        <PromotionPicker
          color={turn}
          onPick={(piece) => attemptMove(promotion.from, promotion.to, piece)}
          onCancel={() => setPromotion(null)}
        />
      )}
    </div>
  );
}

const PROMOTION_PIECES = [
  { piece: "q", name: "queen", white: "\u2655", black: "\u265B" },
  { piece: "n", name: "knight", white: "\u2658", black: "\u265E" },
  { piece: "r", name: "rook", white: "\u2656", black: "\u265C" },
  { piece: "b", name: "bishop", white: "\u2657", black: "\u265D" },
] as const;
type PromotionPiece = (typeof PROMOTION_PIECES)[number]["piece"];

function PromotionPicker({
  color,
  onPick,
  onCancel,
}: {
  color: "w" | "b";
  onPick: (piece: PromotionPiece) => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label="Choose a promotion piece"
      className="absolute inset-0 z-10 flex items-center justify-center bg-ink/40"
      onClick={onCancel}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <div className="flex gap-1 rounded-md border border-line bg-paper p-1.5 shadow-sheet">
        {PROMOTION_PIECES.map((option, index) => (
          <button
            key={option.piece}
            type="button"
            autoFocus={index === 0}
            aria-label={`Promote to ${option.name}`}
            onClick={(event) => {
              event.stopPropagation();
              onPick(option.piece);
            }}
            className="flex h-14 w-14 items-center justify-center rounded text-4xl leading-none text-ink hover:bg-ink/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {color === "w" ? option.white : option.black}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The glyph sits on the corner of its square, the way annotated games mark a move. */
function VerdictBadge({
  verdict,
  orientation,
}: {
  verdict: BoardVerdict;
  orientation: "white" | "black";
}) {
  const file = verdict.square.charCodeAt(0) - 97;
  const rank = Number(verdict.square[1]) - 1;
  const column = orientation === "white" ? file : 7 - file;
  const row = orientation === "white" ? 7 - rank : rank;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute z-[5] flex h-[5.5%] w-[5.5%] min-h-5 min-w-5 items-center justify-center rounded-full font-mono text-xs font-bold leading-none text-paper-raised shadow-sheet",
        verdict.kind === "correct" ? "bg-evergreen" : "bg-clay",
      )}
      style={{ left: `${column * 12.5 + 7.2}%`, top: `${row * 12.5 + 0.4}%` }}
    >
      {verdict.kind === "correct" ? "!" : "?"}
    </span>
  );
}

function findKing(game: Chess, color: "w" | "b"): string | null {
  for (const row of game.board()) {
    for (const cell of row) {
      if (cell && cell.type === "k" && cell.color === color) return cell.square;
    }
  }
  return null;
}
