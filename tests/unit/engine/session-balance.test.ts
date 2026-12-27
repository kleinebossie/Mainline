import { describe, expect, it } from "vitest";

import { generateProgram } from "@/engine/generator";
import { fixedClock } from "@/lib/clock";
import { bandForRating, loadMethodology } from "@/methodology";

const cfg = loadMethodology();
const RATINGS = [650, 1000, 1400, 1800, 2100, 2300];
const BUDGETS = [10, 15, 20, 30, 45, 60, 90, 120];

const session = (
  rating: number,
  minutesPerDay: number,
  extra: Partial<Parameters<typeof generateProgram>[0]> = {},
) => {
  const band = bandForRating(rating, cfg);
  return generateProgram({
    band,
    tacticalRating: rating,
    weaknessSignals: [],
    dueItems: (cfg.endgameCurriculum.positionsByBand[band] ?? []).map(
      ({ id }) => ({ itemRef: id, itemType: "endgame" }),
    ),
    constraints: { minutesPerDay, formats: ["rapid"] },
    hasUnreviewedGames: true,
    clock: fixedClock(1_700_000_000_000),
    config: cfg,
    ...extra,
  }).items;
};

const everySession = RATINGS.flatMap((rating) =>
  BUDGETS.map((minutes) => ({ rating, minutes })),
);

describe("session balance in the active release", () => {
  it.each(everySession)(
    "fits $minutes minutes at $rating without fragments",
    ({ rating, minutes }) => {
      const items = session(rating, minutes);
      const total = items.reduce((sum, item) => sum + item.estMinutes, 0);
      expect(items.length).toBeGreaterThan(0);
      expect(total).toBeLessThanOrEqual(minutes);
      expect(total).toBeGreaterThanOrEqual(minutes * 0.7);
      // A block shorter than this is not worth the switch, except a due review.
      for (const item of items) {
        if (!["spaced_review", "endgame_drill"].includes(item.activityType)) {
          expect(item.estMinutes, item.activityId).toBeGreaterThanOrEqual(5);
        }
      }
      expect(items.map((item) => item.activityType)).not.toEqual(["play_game"]);
    },
  );

  it("puts the weekly focus first and still keeps other work", () => {
    const items = session(1400, 45, { focusAreas: ["endgames"] });
    expect(items[0]!.dimensionsTargeted).toContain("endgames");
    expect(items.length).toBeGreaterThan(1);
    expect(
      items.some((item) => !item.dimensionsTargeted.includes("endgames")),
    ).toBe(true);
  });
});
