// Training for visitors without an account. It runs the same Engine and methodology as a
// saved program, on the history the browser sends. Nothing here writes to the database.

import type { PrismaClient } from "@prisma/client";
import type { z } from "zod";

import { runAdaptation, type ScheduleStateValue } from "@/engine/adaptation";
import { generateProgram } from "@/engine/generator";
import type { ActiveProgram } from "@/db/program";
import { systemClock, type Clock } from "@/lib/clock";
import type {
  GuestAttempt,
  guestBlockInputSchema,
  guestPlanInputSchema,
} from "@/lib/guest-training";
import {
  bandForRating,
  interpretGameFeatures,
  loadMethodology,
  newItemScheduleGrade,
  practiceRating,
  scheduleReview,
  type Band,
  type MethodologyConfig,
  type PracticeAttempt,
} from "@/methodology";
import {
  inRefOrder,
  toPuzzleSolvable,
  trainerPolicy,
  type Solvable,
} from "@/server/board-trainer";
import {
  honestyFor,
  preserveUnfinishedActivities,
  reviewThemesByItemId,
  startOfDayUTC,
  toTodayItem,
  type TodayItem,
  type TodayProgram,
} from "@/server/program";
import { selectBlockPuzzles } from "@/server/puzzle-block";

type Db = Pick<PrismaClient, "lichessPuzzle">;

/** A Today block plus the parts a browser must keep because no database row does. */
export interface GuestBlock extends TodayItem {
  activityId: string;
  dueItemRefs: string[];
}

export interface GuestPlan extends Omit<TodayProgram, "items"> {
  level: number;
  items: GuestBlock[];
}

function curriculumPositions(cfg: MethodologyConfig) {
  return Object.values(cfg.endgameCurriculum.positionsByBand).flat();
}

export interface GuestHistory {
  /** Every attempt at a position the server knows, oldest first. */
  known: GuestAttempt[];
  /** First attempts at known puzzles, oldest first. */
  attempts: PracticeAttempt[];
  level: number;
  schedule: ScheduleStateValue[];
}

/** Replay the browser's log into the state an account would have after the same work. */
export async function replayGuestHistory(
  db: Db,
  input: { startRating: number | null; attempts: readonly GuestAttempt[] },
  cfg: MethodologyConfig,
  clock: Clock = systemClock,
): Promise<GuestHistory> {
  const now = clock.now();
  const log = input.attempts
    .map((attempt) => ({ ...attempt, at: Math.min(attempt.at, now) }))
    .sort((a, b) => a.at - b.at);
  const puzzleIds = [
    ...new Set(log.flatMap((a) => (a.kind === "puzzle" ? [a.ref] : []))),
  ];
  const puzzles =
    puzzleIds.length > 0
      ? await db.lichessPuzzle.findMany({
          where: { puzzleId: { in: puzzleIds } },
          select: { puzzleId: true, rating: true, themes: true },
        })
      : [];
  const puzzleById = new Map(puzzles.map((p) => [p.puzzleId, p]));
  const positionIds = new Set(curriculumPositions(cfg).map((p) => p.id));
  const known = log.filter((a) =>
    a.kind === "puzzle" ? puzzleById.has(a.ref) : positionIds.has(a.ref),
  );

  const seen = new Set<string>();
  const attempts = known.flatMap((attempt): PracticeAttempt[] => {
    const puzzle = puzzleById.get(attempt.ref);
    if (attempt.kind !== "puzzle" || !puzzle || seen.has(attempt.ref))
      return [];
    seen.add(attempt.ref);
    return [
      {
        puzzleRating: puzzle.rating,
        themes: puzzle.themes,
        correct: attempt.correct,
      },
    ];
  });

  // Curriculum positions are in the review queue from the start, as they are for accounts.
  const firstPlayed = new Map<string, number>();
  for (const attempt of known) {
    if (attempt.kind === "endgame" && !firstPlayed.has(attempt.ref)) {
      firstPlayed.set(attempt.ref, attempt.at);
    }
  }
  const newGrade = newItemScheduleGrade(cfg);
  const { scheduleUpdates } = runAdaptation({
    events: known.map((attempt) => ({
      occurredAt: attempt.at,
      itemRef: attempt.ref,
      itemType: attempt.kind,
      correct: attempt.correct,
      solveTimeMs: attempt.solveTimeMs ?? null,
      bandMedianMs: null,
      dimensions: [],
    })),
    skillState: [],
    scheduleState: [...firstPlayed].map(([itemRef, at]) => ({
      itemRef,
      itemType: "endgame",
      fsrs: scheduleReview({ grade: newGrade, fsrsState: null, now: at }, cfg)
        .newState,
      lastGrade: newGrade,
      source: "drill",
    })),
    glickoHistory: [],
    trigger: "guest_replay",
    clock,
    config: cfg,
  });

  return {
    known,
    attempts,
    level: practiceRating(
      {
        startRating:
          input.startRating ?? cfg.assessment.calibration.startRating.value,
        attempts,
      },
      cfg,
    ),
    schedule: scheduleUpdates,
  };
}

function dueItems(
  schedule: readonly ScheduleStateValue[],
  band: Band,
  now: number,
  cfg: MethodologyConfig,
) {
  const played = new Set(schedule.map((state) => state.itemRef));
  return [
    ...schedule
      .filter((state) => state.fsrs.due <= now)
      .sort((a, b) => a.fsrs.due - b.fsrs.due)
      .map(({ itemRef, itemType }) => ({ itemRef, itemType })),
    ...(cfg.endgameCurriculum.positionsByBand[band] ?? [])
      .filter((position) => !played.has(position.id))
      .map((position) => ({ itemRef: position.id, itemType: "endgame" })),
  ];
}

export async function buildGuestPlan(
  db: Db,
  input: z.output<typeof guestPlanInputSchema>,
  clock: Clock = systemClock,
): Promise<GuestPlan> {
  const cfg = loadMethodology();
  const now = clock.now();
  const { attempts, level, schedule } = await replayGuestHistory(
    db,
    input,
    cfg,
    clock,
  );
  const band = bandForRating(level, cfg);
  const { items: drafts } = generateProgram({
    band,
    tacticalRating: level,
    weaknessSignals: interpretGameFeatures(
      { features: input.features, band },
      cfg,
    ),
    dueItems: dueItems(schedule, band, now, cfg),
    constraints: {
      minutesPerDay: input.minutesPerDay,
      formats: input.formats,
      ownedRefs: input.ownedRefs,
    },
    practiceAttempts: attempts,
    hasUnreviewedGames: input.hasUnreviewedGames,
    clock,
    config: cfg,
  });

  const remaining = preserveUnfinishedActivities(
    drafts,
    input.closedBlocks.map((block) => ({
      activityId: block.activityId,
      activityType: block.activityType,
      params: { ...block.params, dueItemRefs: block.dueItemRefs },
    })),
  );
  const rows = remaining.map(
    (draft, index) =>
      ({
        ...draft,
        id: `guest_${now}_${index}`,
        orderIndex: index,
        params: { ...draft.params, estMinutes: draft.estMinutes },
        status: "pending",
        resourceRef: null,
      }) as unknown as ActiveProgram["items"][number],
  );
  const reviewThemes = await reviewThemesByItemId(db, rows);
  const dimensionLabels = new Map(cfg.dimensions.map((d) => [d.id, d.label]));
  const ledger = new Map(cfg.evidenceLedger.map((a) => [a.key, a.source]));

  return {
    id: `guest_${now}`,
    createdAt: new Date(now),
    scheduledDate: startOfDayUTC(now),
    methodologyVersion: cfg.version,
    honesty: honestyFor(cfg),
    level,
    items: rows.map((row, index) => ({
      ...toTodayItem(
        row,
        cfg,
        dimensionLabels,
        ledger,
        input.platform,
        reviewThemes.get(row.id) ?? [],
      ),
      activityId: row.activityId,
      dueItemRefs: [...(remaining[index]?.params.dueItemRefs ?? [])],
    })),
  };
}

/** Fill one guest block with positions and the board rules for this level. */
export async function buildGuestBlock(
  db: Db,
  input: z.output<typeof guestBlockInputSchema>,
) {
  const cfg = loadMethodology();
  const { params, dueItemRefs } = input;

  let solvables: Solvable[];
  if (input.activityType === "endgame_drill") {
    const positions = curriculumPositions(cfg).filter((p) =>
      dueItemRefs.includes(p.id),
    );
    solvables = inRefOrder(positions, dueItemRefs, (p) => p.id).map((p) => ({
      id: p.id,
      kind: "endgame",
      fen: p.fen,
      line: [],
      rating: null,
      themes: [],
      objective: p.objective.value,
      label: p.label,
    }));
  } else if (input.activityType === "spaced_review") {
    const puzzles = await db.lichessPuzzle.findMany({
      where: { puzzleId: { in: dueItemRefs } },
    });
    solvables = inRefOrder(puzzles, dueItemRefs, (p) => p.puzzleId).map(
      toPuzzleSolvable,
    );
  } else {
    const puzzles = await selectBlockPuzzles(db, {
      theme: params.theme,
      themes: params.themes,
      structure: params.structure,
      targetRating: params.targetRating ?? input.level,
      count: params.count ?? cfg.prioritization.volume.dailyPuzzleDose.value,
      excludePuzzleIds: input.seenRefs,
    });
    solvables = puzzles.map(toPuzzleSolvable);
  }

  const attempted = new Set(input.attemptedRefs);
  const open = solvables.filter((solvable) => !attempted.has(solvable.id));
  return {
    solvables: open,
    attemptedCount: solvables.length - open.length,
    ...trainerPolicy(
      {
        band: bandForRating(input.level, cfg),
        targetFocus: input.targetFocus,
      },
      cfg,
    ),
  };
}
