// What the board trainer needs besides the positions. Shared by saved programs and guests.

import type { LichessPuzzle } from "@prisma/client";

import {
  interfaceAffordancesFor,
  rationaleFor,
  redoFlowPolicy,
  type Band,
  type MethodologyConfig,
  type TargetFocus,
} from "@/methodology";

/** Normalized position for the board trainer. */
export interface Solvable {
  id: string;
  kind: "puzzle" | "blunder_drill" | "endgame";
  fen: string;
  // Puzzle lines include the opponent's setup move; drill lines start with the user move.
  // Endgames have no fixed line.
  line: string[];
  rating: number | null;
  themes: string[];
  objective?: "win" | "draw";
  label?: string;
}

export function toPuzzleSolvable(puzzle: LichessPuzzle): Solvable {
  return {
    id: puzzle.puzzleId,
    kind: "puzzle",
    fen: puzzle.fen,
    line:
      puzzle.moves.trim().length > 0 ? puzzle.moves.trim().split(/\s+/) : [],
    rating: puzzle.rating,
    themes: puzzle.themes,
  };
}

/** Sort rows into the order of the references that asked for them. */
export function inRefOrder<T>(
  rows: readonly T[],
  refs: readonly string[],
  refOf: (row: T) => string,
): T[] {
  const order = new Map(refs.map((ref, index) => [ref, index]));
  return [...rows].sort(
    (a, b) => (order.get(refOf(a)) ?? 0) - (order.get(refOf(b)) ?? 0),
  );
}

/** Board aids and hints, both from one methodology release. */
export function trainerPolicy(
  { band, targetFocus }: { band: Band; targetFocus: TargetFocus },
  cfg: MethodologyConfig,
) {
  const affordances = interfaceAffordancesFor({ band, targetFocus }, cfg);
  const redoPolicy = redoFlowPolicy(cfg);
  const hintSource = cfg.evidenceLedger.find(
    (entry) => entry.key === redoPolicy.hint.citationKey,
  )?.source;
  return {
    affordances,
    restrictionRationale: affordances.restricted
      ? rationaleFor(affordances.restrictionRationaleKey, cfg)
      : null,
    redoFlow: {
      hint: {
        ...redoPolicy.hint,
        citationSource: hintSource ?? redoPolicy.hint.citationKey,
      },
    },
  };
}
