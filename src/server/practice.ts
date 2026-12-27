// Persists personal practice items and schedules. Engine and methodology own decisions.
// Schedule seeding uses an injected clock for reproducibility.

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  newItemScheduleGrade,
  scheduleReview,
  type Band,
  type MethodologyConfig,
} from "@/methodology";
import { upsertPracticeItem } from "@/db/practice";
import { findScheduleStates, upsertScheduleState } from "@/db/tracker";
import { systemClock, type Clock } from "@/lib/clock";

type EndgameDb = Pick<PrismaClient, "practiceItem" | "scheduleState">;

/** Reuse curated position source refs and preserve existing review progress. */
export async function ensureEndgameDrills(
  db: EndgameDb,
  userId: string,
  band: Band,
  cfg: MethodologyConfig,
  clock: Clock = systemClock,
): Promise<{ created: number }> {
  const positions = cfg.endgameCurriculum.positionsByBand[band] ?? [];
  if (positions.length === 0) return { created: 0 };

  const now = clock.now();
  let created = 0;
  for (const pos of positions) {
    const item = await upsertPracticeItem(db, {
      userId,
      kind: "endgame",
      fen: pos.fen,
      // Endgames are played out, so they have no fixed solution line.
      solutionLine: [],
      sourceRef: `endgame:${pos.id}`,
      methodologyKey: pos.id,
    });

    const existing = await findScheduleStates(db, userId, [
      { itemType: "endgame", itemRef: item.id },
    ]);
    if (existing.length > 0) continue;

    const grade = newItemScheduleGrade(cfg);
    const { newState } = scheduleReview({ grade, fsrsState: null, now }, cfg);
    await upsertScheduleState(db, {
      userId,
      itemRef: item.id,
      itemType: "endgame",
      fsrsState: newState as unknown as Prisma.InputJsonValue,
      due: new Date(now),
      lastGrade: grade,
      source: "drill",
    });
    created++;
  }

  return { created };
}
