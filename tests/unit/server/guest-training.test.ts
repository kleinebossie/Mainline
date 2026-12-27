import { describe, expect, it } from "vitest";

import { DAY_MS, fixedClock } from "@/lib/clock";
import {
  guestBlockInputSchema,
  guestPlanInputSchema,
  type GuestAttempt,
} from "@/lib/guest-training";
import { loadMethodology } from "@/methodology";
import {
  buildGuestBlock,
  buildGuestPlan,
  replayGuestHistory,
} from "@/server/guest-training";

const NOW = Date.UTC(2026, 11, 27, 12);
const cfg = loadMethodology();

const catalog = Array.from({ length: 400 }, (_, index) => ({
  puzzleId: `p${index}`,
  fen: "6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1",
  moves: "g8h8 d1d8",
  rating: 1000 + index * 2,
  ratingDeviation: 80,
  popularity: 95,
  nbPlays: 5000,
  themes: ["fork", "mix"],
  openingTags: [],
}));

const db = {
  lichessPuzzle: {
    findMany: async ({
      where,
      take,
    }: {
      where: {
        puzzleId?: { in?: string[]; notIn?: string[] };
        rating?: { gte?: number; lte?: number; lt?: number };
      };
      take?: number;
    }) =>
      catalog
        .filter(
          (p) =>
            (!where.puzzleId?.in || where.puzzleId.in.includes(p.puzzleId)) &&
            !where.puzzleId?.notIn?.includes(p.puzzleId) &&
            p.rating >= (where.rating?.gte ?? 0) &&
            p.rating <= (where.rating?.lte ?? 9999) &&
            p.rating < (where.rating?.lt ?? 9999),
        )
        .slice(0, take),
  },
} as never;

const attempt = (
  ref: string,
  correct: boolean,
  daysAgo: number,
  kind: GuestAttempt["kind"] = "puzzle",
): GuestAttempt => ({ kind, ref, correct, at: NOW - daysAgo * DAY_MS });

const planInput = (overrides: Record<string, unknown> = {}) =>
  guestPlanInputSchema.parse({
    startRating: 1450,
    minutesPerDay: 30,
    formats: ["rapid"],
    attempts: [],
    hasUnreviewedGames: false,
    ...overrides,
  });

describe("guest history", () => {
  it("moves the level with results and ignores puzzles it cannot verify", async () => {
    const level = async (attempts: GuestAttempt[]) =>
      (
        await replayGuestHistory(
          db,
          { startRating: 1450, attempts },
          cfg,
          fixedClock(NOW),
        )
      ).level;

    expect(await level([])).toBe(1450);
    expect(await level([attempt("p225", true, 1)])).toBeGreaterThan(1450);
    expect(await level([attempt("p225", false, 1)])).toBeLessThan(1450);
    expect(await level([attempt("invented", true, 1)])).toBe(1450);
  });

  it("schedules a missed puzzle and pushes it out after a later success", async () => {
    const replay = (attempts: GuestAttempt[]) =>
      replayGuestHistory(
        db,
        { startRating: 1450, attempts },
        cfg,
        fixedClock(NOW),
      );
    const missed = await replay([attempt("p1", false, 5)]);
    const recovered = await replay([
      attempt("p1", false, 5),
      attempt("p1", true, 1),
    ]);
    expect(missed.schedule).toHaveLength(1);
    expect(missed.schedule[0]!.fsrs.due).toBeLessThan(NOW);
    expect(recovered.schedule[0]!.fsrs.due).toBeGreaterThan(NOW);
  });
});

describe("guest plan", () => {
  it("balances one endgame with tactics in a first session", async () => {
    const plan = await buildGuestPlan(db, planInput(), fixedClock(NOW));
    const types = plan.items.map((item) => item.activityType);

    expect(types).toContain("puzzle_theme");
    expect(types).not.toContain("analyse");
    const endgames = plan.items.filter(
      (item) => item.activityType === "endgame_drill",
    );
    expect(endgames.flatMap((item) => item.dueItemRefs)).toHaveLength(1);
    expect(
      plan.items.reduce((sum, item) => sum + (item.estMinutes ?? 0), 0),
    ).toBeLessThanOrEqual(30);
    // Evidence comes from the release, never from the browser.
    const keys = new Set(cfg.evidenceLedger.map((entry) => entry.key));
    expect(plan.items.every((item) => keys.has(item.citationKey))).toBe(true);
  });

  it("plans due reviews and leaves out work closed today", async () => {
    const attempts = [attempt("p1", false, 5)];
    const plan = await buildGuestPlan(
      db,
      planInput({ attempts }),
      fixedClock(NOW),
    );
    const review = plan.items.find(
      (item) => item.activityType === "spaced_review",
    );
    expect(review?.dueItemRefs).toEqual(["p1"]);

    const replanned = await buildGuestPlan(
      db,
      planInput({ attempts, minutesPerDay: 60, closedBlocks: plan.items }),
      fixedClock(NOW),
    );
    expect(
      replanned.items.filter((item) =>
        plan.items.some((done) => done.activityId === item.activityId),
      ),
    ).toEqual([]);
  });
});

describe("guest block", () => {
  it("rebuilds the same block after a reload without its solved positions", async () => {
    const input = {
      activityType: "puzzle_theme" as const,
      params: { theme: "fork", track: "pattern" as const, count: 4 },
      level: 1450,
      seenRefs: ["p200"],
    };
    const first = await buildGuestBlock(db, guestBlockInputSchema.parse(input));
    const ids = first.solvables.map((s) => s.id);
    expect(ids).toHaveLength(4);
    expect(ids).not.toContain("p200");

    const reloaded = await buildGuestBlock(
      db,
      guestBlockInputSchema.parse({ ...input, attemptedRefs: [ids[0]] }),
    );
    expect(reloaded.solvables.map((s) => s.id)).toEqual(ids.slice(1));
    expect(reloaded.attemptedCount).toBe(1);
  });

  it("serves curriculum endgames with their objective", async () => {
    const position = Object.values(cfg.endgameCurriculum.positionsByBand)
      .flat()
      .at(0)!;
    const block = await buildGuestBlock(
      db,
      guestBlockInputSchema.parse({
        activityType: "endgame_drill",
        params: {},
        dueItemRefs: [position.id],
        level: 1450,
      }),
    );
    expect(block.solvables).toMatchObject([
      {
        kind: "endgame",
        fen: position.fen,
        objective: position.objective.value,
      },
    ]);
  });
});
