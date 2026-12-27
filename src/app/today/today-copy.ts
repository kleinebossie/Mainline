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
        ? `Missed before: ${item.reviewThemes.join(", ")}`
        : "Positions you missed in earlier sessions";
    case "blunder_drill":
      return "Positions where you went wrong in your games";
    case "endgame_drill":
      return "Play out a key position to the win or the draw";
    case "puzzle_theme":
      return item.params.track === "calculation"
        ? "Harder puzzles. Work out the full line before moving"
        : "Mixed themes at your current level";
    case "analyse":
      return "Find better moves in a recent game";
    case "book":
      return "Read a section, then log what you covered";
    case "play_game":
      return "Play on Lichess or Chess.com, then mark done";
    default:
      return "Finish away from Mainline, then mark done";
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
