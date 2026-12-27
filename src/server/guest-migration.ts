// Moves the training a visitor did in this browser into their new account. It only fills
// gaps: an account that already has a plan, an estimate, or a connection keeps its own.

import type { Prisma, PrismaClient } from "@prisma/client";
import type { z } from "zod";

import { lockUserProgramMutation } from "@/db/user-mutation-lock";
import { systemClock, type Clock } from "@/lib/clock";
import type { guestMigrationInputSchema } from "@/lib/guest-training";
import {
  loadMethodology,
  rationaleFor,
  type MethodologyConfig,
} from "@/methodology";
import { replayGuestHistory } from "@/server/guest-training";
import { captureOperationalEvent } from "@/server/observability";
import { isOnboardingComplete } from "@/server/onboarding";
import { upsertPracticeItem } from "@/db/practice";
import { generateAndSaveProgram, startOfDayUTC } from "@/server/program";

type Input = z.output<typeof guestMigrationInputSchema>;

const json = (value: unknown) => value as Prisma.InputJsonValue;

export interface GuestMigrationResult {
  itemsMigrated: number;
  hasAssessment: boolean;
  hasConstraints: boolean;
}

/** Today's finished blocks. The evidence text comes from the config, not from the browser. */
function closedBlockRows(
  blocks: Input["closedBlocks"],
  date: Date,
  cfg: MethodologyConfig,
) {
  return blocks.flatMap((block) => {
    const activity = cfg.activities.find(
      (candidate) =>
        candidate.id === block.activityId &&
        candidate.activityType === block.activityType,
    );
    if (!activity) return [];
    const rationale = rationaleFor(activity.rationaleKey, cfg);
    return [
      {
        date,
        activityId: activity.id,
        activityType: activity.activityType,
        params: json({ ...block.params, dueItemRefs: block.dueItemRefs }),
        dimensionsTargeted: activity.dimensions,
        rationaleKey: activity.rationaleKey,
        rationaleText: rationale.value,
        evidenceGrade: rationale.grade,
        evidenceTier: rationale.tier,
        citationKey: rationale.citationKey,
        confidence: "low",
        soften: rationale.soften,
        status: block.status,
      },
    ];
  });
}

export async function migrateGuestSession(
  db: PrismaClient,
  userId: string,
  input: Input,
  clock: Clock = systemClock,
): Promise<GuestMigrationResult> {
  const cfg = loadMethodology();
  const now = clock.now();
  const today = startOfDayUTC(now);
  const { known, level, schedule } = await replayGuestHistory(
    db,
    input,
    cfg,
    clock,
  );
  const positions = new Map(
    Object.values(cfg.endgameCurriculum.positionsByBand)
      .flat()
      .map((position) => [position.id, position]),
  );

  const result = await db.$transaction(
    async (tx) => {
      await lockUserProgramMutation(tx, userId);

      const constraintCount = await tx.constraintSet.count({
        where: { userId },
      });
      const { constraints } = input;
      if (constraints && constraintCount === 0) {
        await tx.constraintSet.create({
          data: {
            userId,
            minutesPerDay: constraints.minutesPerDay,
            daysPerWeek: constraints.daysPerWeek,
            goals: json(constraints.goals),
            ownedResources: json(constraints.ownedResources),
            formatPrefs: json(constraints.formatPrefs),
            sessionStyle: json(constraints.sessionStyle),
            isCurrent: true,
            version: 1,
          },
        });
      }

      for (const { platform, externalUsername, ratings } of input.connections) {
        const key = { userId_platform: { userId, platform } };
        if (await tx.platformConnection.findUnique({ where: key })) continue;
        await tx.platformConnection.create({
          data: { userId, platform, externalUsername, status: "active" },
        });
        if (Object.keys(ratings).length > 0) {
          await tx.chessProfileSnapshot.create({
            data: {
              userId,
              platform,
              capturedAt: new Date(now),
              ratings: json(ratings),
              totalGames: 0,
              raw: {},
            },
          });
        }
      }
      const primary = input.connections[0]?.platform;
      if (primary) {
        await tx.user.updateMany({
          where: { id: userId, primaryPlatform: null },
          data: { primaryPlatform: primary },
        });
      }

      // The estimate already includes the attempts below, so it counts from now on.
      const assessment = await tx.assessment.findUnique({ where: { userId } });
      const hasEstimate = input.calibration !== null || known.length > 0;
      if (hasEstimate && !assessment?.completedAt) {
        const estimate = {
          completedAt: new Date(now),
          calibrationResponses: [],
          tacticalRatingEstimate: Math.round(level),
          uncertainty: Math.round(
            input.calibration?.uncertainty ??
              cfg.assessment.calibration.uncertaintyBase.value,
          ),
          methodologyVersion: cfg.version,
        };
        await tx.assessment.upsert({
          where: { userId },
          create: { userId, ...estimate },
          update: estimate,
        });
      }

      const practiceItemIds = new Map<string, string>();
      for (const { itemRef, itemType } of schedule) {
        const position =
          itemType === "endgame" ? positions.get(itemRef) : undefined;
        if (!position) continue;
        const item = await upsertPracticeItem(tx, {
          userId,
          kind: "endgame",
          fen: position.fen,
          solutionLine: [],
          sourceRef: `endgame:${position.id}`,
          methodologyKey: position.id,
        });
        practiceItemIds.set(position.id, item.id);
      }
      await tx.scheduleState.createMany({
        skipDuplicates: true,
        data: schedule.map((state) => ({
          userId,
          itemRef: practiceItemIds.get(state.itemRef) ?? state.itemRef,
          itemType: state.itemType,
          fsrsState: json(state.fsrs),
          due: new Date(state.fsrs.due),
          lastGrade: state.lastGrade,
          source: state.source,
        })),
      });
      await tx.activityEvent.createMany({
        skipDuplicates: true,
        data: known.map((attempt) => ({
          userId,
          // The same request twice, from two open tabs, must not count twice.
          requestId: `guest:${attempt.kind}:${attempt.ref}:${attempt.at}`,
          type: attempt.kind === "puzzle" ? "puzzle_attempt" : "drill_done",
          occurredAt: new Date(attempt.at),
          payload: json({
            correct: attempt.correct,
            ...(attempt.solveTimeMs === undefined
              ? {}
              : { solveTimeMs: Math.round(attempt.solveTimeMs) }),
            ...(attempt.kind === "puzzle"
              ? { puzzleId: attempt.ref }
              : { practiceItemId: practiceItemIds.get(attempt.ref) }),
          }),
          source: "user",
        })),
      });

      const plannedToday = await tx.program.count({
        where: { userId, items: { some: { date: today } } },
      });
      const closed =
        plannedToday === 0
          ? closedBlockRows(input.closedBlocks, today, cfg)
          : [];
      if (closed.length > 0) {
        await tx.program.create({
          data: {
            userId,
            methodologyVersion: cfg.version,
            status: "superseded",
            generationInput: { source: "guest_migration" },
            items: {
              create: closed.map((row, orderIndex) => ({ ...row, orderIndex })),
            },
          },
        });
      }
      return {
        needsPlan: closed.length > 0,
        summary: {
          itemsMigrated: closed.length,
          hasAssessment: hasEstimate,
          hasConstraints: constraints !== null,
        },
      };
    },
    { timeout: 20_000 },
  );

  // Without this, Today would plan a whole new day and repeat the finished blocks.
  if (result.needsPlan && (await isOnboardingComplete(db, userId))) {
    try {
      await generateAndSaveProgram(db, userId, clock, {
        preserveCompletedToday: true,
        reuseExistingDate: false,
      });
    } catch {
      // The history is saved. Today plans the session when it opens.
      captureOperationalEvent({
        operation: "program_generation",
        status: "error",
      });
    }
  }
  return result.summary;
}
