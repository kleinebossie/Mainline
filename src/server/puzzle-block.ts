// Fills a puzzle block from the catalog. Shared by saved programs and guest sessions.

import type { LichessPuzzle, PrismaClient } from "@prisma/client";

import { DEFAULT_PUZZLE_RATING_WINDOW, selectPuzzles } from "@/db/puzzles";
import { planThemeSlots } from "@/engine/practice-block";
import type { PracticeStructureKind } from "@/methodology";

/** Rare themes at extreme ratings need a wider search before giving up on the theme. */
const RATING_WINDOWS = [
  DEFAULT_PUZZLE_RATING_WINDOW,
  DEFAULT_PUZZLE_RATING_WINDOW * 2,
  DEFAULT_PUZZLE_RATING_WINDOW * 4,
];

export interface PuzzleBlockSpec {
  theme: string | null;
  themes?: readonly string[];
  structure?: PracticeStructureKind;
  targetRating: number;
  count: number;
  excludePuzzleIds: readonly string[];
}

/** Selection is deterministic: the same spec and catalog always give the same block. */
export async function selectBlockPuzzles(
  db: Pick<PrismaClient, "lichessPuzzle">,
  spec: PuzzleBlockSpec,
): Promise<LichessPuzzle[]> {
  const themes = spec.themes?.length ? spec.themes : [spec.theme ?? "mix"];
  const slots = planThemeSlots(
    themes,
    spec.count,
    spec.structure ?? "blocked",
  );
  const used = new Set(spec.excludePuzzleIds);

  const take = async (theme: string, count: number) => {
    const found: LichessPuzzle[] = [];
    for (const ratingWindow of RATING_WINDOWS) {
      if (found.length >= count) break;
      const puzzles = await selectPuzzles(db, {
        theme,
        ratingTarget: spec.targetRating,
        ratingWindow,
        count: count - found.length,
        excludePuzzleIds: [...used],
      });
      for (const puzzle of puzzles) {
        used.add(puzzle.puzzleId);
        found.push(puzzle);
      }
    }
    return found;
  };

  const byTheme = new Map<string, LichessPuzzle[]>();
  for (const theme of new Set(slots)) {
    const wanted = slots.filter((slot) => slot === theme).length;
    byTheme.set(theme, await take(theme, wanted));
  }
  const missing =
    slots.length -
    [...byTheme.values()].reduce((sum, puzzles) => sum + puzzles.length, 0);
  const fill =
    missing > 0 && !themes.includes("mix") ? await take("mix", missing) : [];

  return slots.flatMap((theme) => {
    const next = byTheme.get(theme)?.shift() ?? fill.shift();
    return next ? [next] : [];
  });
}
