// Rating resolution and game-feature gathering from persisted data. Extracted from
// program.ts to break the program <-> decision-input import cycle. This is a leaf read
// module: no imports from program.ts or decision-input.ts, so both can depend on it
// without creating a cycle.

import type { PrismaClient } from "@prisma/client";

import {
  practiceRating,
  type MethodologyConfig,
  type PracticeAttempt,
} from "@/methodology";
import {
  calibrationRatingFromSnapshot,
  playingRatingFromSnapshot,
  highestLiveRatingFromSnapshot,
} from "@/lib/rating-snapshot";
import {
  rawGameFeaturesSchema,
  type RawGameFeatures,
} from "@/lib/raw-features";
import {
  findFreshPuzzleAttempts,
  findRecentPuzzleAttempts,
} from "@/db/tracker";

type Db = Pick<
  PrismaClient,
  | "assessment"
  | "chessProfileSnapshot"
  | "user"
  | "analysisResult"
  | "activityEvent"
  | "lichessPuzzle"
>;

export interface PracticeLevel {
  startRating: number;
  /** First attempts at fresh puzzles since the starting estimate, oldest first. */
  attempts: PracticeAttempt[];
  rating: number;
}

/** The current puzzle level: the onboarding estimate moved by every fresh attempt since. */
export async function resolvePracticeLevel(
  db: Db,
  userId: string,
  cfg: MethodologyConfig,
): Promise<PracticeLevel> {
  const assessment = await db.assessment.findUnique({
    where: { userId },
    select: { tacticalRatingEstimate: true, completedAt: true },
  });
  const calibrated = assessment?.tacticalRatingEstimate ?? null;
  const startRating =
    calibrated ?? (await platformPuzzleRating(db, userId, cfg));
  const attempts = await loadPracticeAttempts(
    db,
    userId,
    cfg,
    calibrated === null ? null : (assessment?.completedAt ?? null),
  );
  return {
    startRating,
    attempts,
    rating: practiceRating({ startRating, attempts }, cfg),
  };
}

/** The rating that sets puzzle difficulty. */
export async function resolveTacticalRating(
  db: Db,
  userId: string,
  cfg: MethodologyConfig,
): Promise<number> {
  return (await resolvePracticeLevel(db, userId, cfg)).rating;
}

async function loadPracticeAttempts(
  db: Db,
  userId: string,
  cfg: MethodologyConfig,
  since: Date | null,
): Promise<PracticeAttempt[]> {
  const limit = cfg.difficulty.practiceRating?.historyAttempts.value;
  if (!limit) return [];
  const rows = await findFreshPuzzleAttempts(db, userId, { limit, since });
  const attempts = rows.flatMap((row) => {
    const payload = row.payload as { puzzleId?: unknown; correct?: unknown };
    return typeof payload?.puzzleId === "string" &&
      typeof payload.correct === "boolean"
      ? [{ puzzleId: payload.puzzleId, correct: payload.correct }]
      : [];
  });
  if (attempts.length === 0) return [];
  const puzzles = await db.lichessPuzzle.findMany({
    where: { puzzleId: { in: [...new Set(attempts.map((a) => a.puzzleId))] } },
    select: { puzzleId: true, rating: true, themes: true },
  });
  const byId = new Map(puzzles.map((puzzle) => [puzzle.puzzleId, puzzle]));
  return attempts.flatMap(({ puzzleId, correct }) => {
    const puzzle = byId.get(puzzleId);
    return puzzle
      ? [{ puzzleRating: puzzle.rating, themes: puzzle.themes, correct }]
      : [];
  });
}

async function platformPuzzleRating(
  db: Db,
  userId: string,
  cfg: MethodologyConfig,
): Promise<number> {
  const snap = await db.chessProfileSnapshot.findFirst({
    where: { userId },
    orderBy: { capturedAt: "desc" },
    select: { ratings: true },
  });
  return (
    calibrationRatingFromSnapshot(snap?.ratings) ??
    cfg.assessment.calibration.startRating.value
  );
}

/** Use playing strength for analysis bands, never puzzle rating. */
export async function resolvePlayingRating(
  db: Db,
  userId: string,
  cfg: MethodologyConfig,
  gameRating?: number | null,
): Promise<number> {
  if (gameRating != null && Number.isFinite(gameRating)) return gameRating;
  const snap = await db.chessProfileSnapshot.findFirst({
    where: { userId },
    orderBy: { capturedAt: "desc" },
    select: { ratings: true },
  });
  return (
    playingRatingFromSnapshot(snap?.ratings) ??
    (await resolveTacticalRating(db, userId, cfg))
  );
}

/** Use the highest live-game rating on the primary platform for library bands. */
export async function resolveLibraryRating(
  db: Db,
  userId: string,
  cfg: MethodologyConfig,
): Promise<number> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { primaryPlatform: true },
  });
  const snap = await db.chessProfileSnapshot.findFirst({
    where: user?.primaryPlatform
      ? { userId, platform: user.primaryPlatform }
      : { userId },
    orderBy: { capturedAt: "desc" },
    select: { ratings: true },
  });
  return (
    highestLiveRatingFromSnapshot(snap?.ratings) ??
    (await resolveTacticalRating(db, userId, cfg))
  );
}

export async function gatherFeatures(
  db: Db,
  userId: string,
): Promise<RawGameFeatures[]> {
  const rows = await db.analysisResult.findMany({
    where: { game: { userId } },
    select: { rawFeatures: true },
    orderBy: { analyzedAt: "desc" },
  });
  const features: RawGameFeatures[] = [];
  for (const row of rows) {
    const parsed = rawGameFeaturesSchema.safeParse(row.rawFeatures);
    if (parsed.success) features.push(parsed.data);
  }
  return features;
}

/** Raw recent success rates by puzzle track. */
export async function gatherRecentSuccessByTrack(
  db: Db,
  userId: string,
): Promise<{ pattern?: number; calculation?: number }> {
  const rows = await findRecentPuzzleAttempts(db, userId, 50);
  const agg: Record<"pattern" | "calculation", { s: number; n: number }> = {
    pattern: { s: 0, n: 0 },
    calculation: { s: 0, n: 0 },
  };
  for (const row of rows) {
    const params = (row.programItem?.params ?? null) as {
      track?: unknown;
    } | null;
    const track = params?.track;
    if (track !== "pattern" && track !== "calculation") continue;
    const correct = (row.payload as { correct?: unknown } | null)?.correct;
    if (typeof correct !== "boolean") continue;
    agg[track].n += 1;
    if (correct) agg[track].s += 1;
  }
  const out: { pattern?: number; calculation?: number } = {};
  if (agg.pattern.n > 0) out.pattern = agg.pattern.s / agg.pattern.n;
  if (agg.calculation.n > 0)
    out.calculation = agg.calculation.s / agg.calculation.n;
  return out;
}
