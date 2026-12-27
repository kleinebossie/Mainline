import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import { DAY_MS, fixedClock } from "@/lib/clock";
import {
  guestMigrationInputSchema,
  type GuestMigrationInput,
} from "@/lib/guest-training";
import { EMPTY_CONSTRAINTS } from "@/lib/constraints";
import { loadMethodology } from "@/methodology";
import { migrateGuestSession } from "@/server/guest-migration";

const NOW = Date.UTC(2026, 11, 27, 12);
const cfg = loadMethodology();
const position = Object.values(
  cfg.endgameCurriculum.positionsByBand,
).flat()[0]!;

interface AccountState {
  constraintSets?: number;
  linked?: string[];
  calibratedAt?: Date | null;
  programsToday?: number;
}

function fakeDb({
  constraintSets = 0,
  linked = [],
  calibratedAt = null,
  programsToday = 0,
}: AccountState = {}) {
  const created = vi.fn();
  const record =
    (table: string) =>
    async ({ data }: { data: unknown }) => {
      created(table, data);
      return { id: `${table}-1` };
    };
  const db = {
    lichessPuzzle: {
      findMany: async () => [
        { puzzleId: "p1", rating: 1500, themes: ["fork"] },
      ],
    },
    constraintSet: {
      count: async () => constraintSets,
      create: record("constraintSet"),
      // Onboarding is incomplete, so the migration does not plan a session itself.
      findFirst: async () => null,
    },
    platformConnection: {
      findUnique: async ({
        where,
      }: {
        where: { userId_platform: { platform: string } };
      }) =>
        linked.includes(where.userId_platform.platform) ? { id: "c1" } : null,
      create: record("platformConnection"),
      findFirst: async () => null,
      count: async () => 0,
    },
    chessProfileSnapshot: { create: record("snapshot") },
    user: { updateMany: async () => ({ count: 1 }) },
    assessment: {
      findUnique: async () =>
        calibratedAt ? { completedAt: calibratedAt } : null,
      upsert: async ({ create }: { create: unknown }) =>
        created("assessment", create),
    },
    practiceItem: { upsert: async () => ({ id: "practice-1" }) },
    scheduleState: { createMany: record("schedule") },
    activityEvent: { createMany: record("events") },
    program: { count: async () => programsToday, create: record("program") },
    $transaction: async (run: (tx: unknown) => unknown) => run(db),
  };
  const rows = (table: string) =>
    created.mock.calls.flatMap(([name, data]) =>
      name === table ? [data] : [],
    );
  return { db: db as unknown as PrismaClient, rows };
}

const migrate = (
  db: PrismaClient,
  overrides: Partial<GuestMigrationInput> = {},
) =>
  migrateGuestSession(
    db,
    "u1",
    guestMigrationInputSchema.parse({
      constraints: { ...EMPTY_CONSTRAINTS, minutesPerDay: 25 },
      calibration: { uncertainty: 150 },
      startRating: 1600,
      connections: [
        {
          platform: "lichess",
          externalUsername: "someone",
          ratings: { rapid: { rating: 1550, rd: 60 } },
        },
      ],
      attempts: [
        { kind: "puzzle", ref: "p1", correct: false, at: NOW - DAY_MS },
        { kind: "puzzle", ref: "invented", correct: true, at: NOW - DAY_MS },
        { kind: "endgame", ref: position.id, correct: true, at: NOW - DAY_MS },
      ],
      closedBlocks: [
        {
          activityId: cfg.activities[0]!.id,
          activityType: cfg.activities[0]!.activityType,
          params: {},
          status: "done",
        },
      ],
      ...overrides,
    }),
    fixedClock(NOW),
  );

describe("guest migration", () => {
  it("moves the settings, level, reviews, and finished blocks into a new account", async () => {
    const { db, rows } = fakeDb();
    await expect(migrate(db)).resolves.toEqual({
      itemsMigrated: 1,
      hasAssessment: true,
      hasConstraints: true,
    });

    expect(rows("constraintSet")).toMatchObject([
      { minutesPerDay: 25, isCurrent: true },
    ]);
    expect(rows("platformConnection")).toMatchObject([
      { platform: "lichess", externalUsername: "someone" },
    ]);
    expect(rows("snapshot")).toHaveLength(1);
    // One missed puzzle lowers the level that the calibration set.
    const [assessment] = rows("assessment") as {
      tacticalRatingEstimate: number;
      uncertainty: number;
    }[];
    expect(assessment!.tacticalRatingEstimate).toBeLessThan(1600);
    expect(assessment!.uncertainty).toBe(150);
  });

  it("keeps only attempts at positions it knows, under repeatable request ids", async () => {
    const { db, rows } = fakeDb();
    await migrate(db);
    expect(rows("events")).toMatchObject([
      [
        {
          requestId: `guest:puzzle:p1:${NOW - DAY_MS}`,
          type: "puzzle_attempt",
          payload: { puzzleId: "p1", correct: false },
        },
        { type: "drill_done", payload: { practiceItemId: "practice-1" } },
      ],
    ]);
    expect(rows("schedule")).toMatchObject([
      expect.arrayContaining([
        expect.objectContaining({ itemRef: "p1", itemType: "puzzle" }),
        expect.objectContaining({ itemRef: "practice-1", itemType: "endgame" }),
      ]),
    ]);
  });

  it("takes the evidence text from the config and drops unknown activities", async () => {
    const { db, rows } = fakeDb();
    await migrate(db, {
      closedBlocks: [
        {
          activityId: cfg.activities[0]!.id,
          activityType: cfg.activities[0]!.activityType,
          params: { rationaleText: "forged" },
          status: "skipped",
        },
        {
          activityId: "forged",
          activityType: "forged",
          params: {},
          status: "done",
        },
      ],
    });
    const [program] = rows("program") as {
      items: { create: { rationaleText: string; status: string }[] };
    }[];
    expect(program!.items.create).toHaveLength(1);
    expect(program!.items.create[0]!.status).toBe("skipped");
    expect(program!.items.create[0]!.rationaleText).not.toBe("forged");
  });

  it("does not replace what an existing account already has", async () => {
    const { db, rows } = fakeDb({
      constraintSets: 1,
      linked: ["lichess"],
      calibratedAt: new Date(NOW),
      programsToday: 1,
    });
    await migrate(db);
    for (const table of [
      "constraintSet",
      "platformConnection",
      "snapshot",
      "assessment",
      "program",
    ]) {
      expect(rows(table), table).toEqual([]);
    }
  });
});
