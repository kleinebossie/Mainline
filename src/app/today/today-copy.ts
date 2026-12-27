import type { TodayItem } from "@/server/program";

export function isSameUtcDay(left: Date, right: Date): boolean {
  return left.toISOString().slice(0, 10) === right.toISOString().slice(0, 10);
}

export function minutesLabel(minutes: number | null | undefined): string {
  return minutes == null ? "" : `${Math.max(1, Math.round(minutes))} min`;
}

/** What this block is, in one line. */
export function itemSummary(item: TodayItem): string {
  switch (item.activityType) {
    case "spaced_review":
      return item.reviewThemes.length > 0
        ? `Puzzles you missed before: ${item.reviewThemes.join(", ")}`
        : "Puzzles you missed before";
    case "blunder_drill":
      return "Positions where you went wrong in your own games";
    case "endgame_drill":
      return "Play a key endgame out against Stockfish";
    case "puzzle_theme":
      return item.params.track === "calculation"
        ? "Harder puzzles. Work out the whole line before you move"
        : "Puzzles near your level";
    case "analyse":
      return "Go through a recent game and find the moves that decided it";
    case "book":
      return "Read, then log what you covered";
    case "play_game":
      return "Play, then mark it done";
    default:
      return "Do this away from Mainline, then mark it done";
  }
}

export function isClosedItem(item: Pick<TodayItem, "status">): boolean {
  return item.status === "done" || item.status === "skipped";
}

/** The trainer saves these on its own, so they have no "Mark done". */
export function savesItself(item: TodayItem): boolean {
  return (
    item.delivery === "internal" &&
    [
      "puzzle_theme",
      "spaced_review",
      "blunder_drill",
      "endgame_drill",
    ].includes(item.activityType)
  );
}
