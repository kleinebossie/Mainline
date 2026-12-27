import { describe, expect, it } from "vitest";

import { loadMethodology } from "@/methodology";
import { averageReviewMinutes, planReviewQueue } from "@/server/game-review";

const cfg = loadMethodology();
const NOW = Date.UTC(2026, 11, 27, 12);
const HOUR = 3_600_000;
const average = averageReviewMinutes(cfg);

const queue = (
  overrides: Partial<Parameters<typeof planReviewQueue>[0]> = {},
) =>
  planReviewQueue(
    {
      budgetMinutes: average * 2,
      reviews: [],
      candidates: [],
      playingRating: 1400,
      closed: false,
      now: NOW,
      ...overrides,
    },
    cfg,
  );

const game = (id: string, scanned: boolean, hoursAgo = 1) => ({
  id,
  scanned,
  result: "loss",
  playedAtMs: NOW - hoursAgo * HOUR,
});

describe("review queue", () => {
  it("prefers a scanned game and falls back to one that still needs a scan", () => {
    const newer = game("new", false, 1);
    const older = game("old", true, 30);
    expect(queue({ candidates: [newer, older] }).nextGameId).toBe("old");
    expect(queue({ candidates: [newer] }).nextGameId).toBe("new");
    expect(queue().nextGameId).toBeNull();
  });

  it("finishes when the planned reviews are done", () => {
    const review = { durationSeconds: average * 60 };
    expect(queue({ reviews: [review] })).toMatchObject({
      completed: 1,
      targetCount: 2,
      finished: false,
    });
    expect(queue({ reviews: [review, review] }).finished).toBe(true);
  });

  it("falls back to one review for a block without a time budget", () => {
    expect(queue({ budgetMinutes: null }).targetCount).toBe(1);
  });

  it("reports a block that was closed on Today", () => {
    expect(queue({ closed: true }).closed).toBe(true);
  });
});
