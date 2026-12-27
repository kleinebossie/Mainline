// Persists behavioral calibration outcomes. Methodology owns all graded decisions.
// Tracks run in configured order, with the first track supplying the primary estimate.

import type { Prisma, PrismaClient, LichessPuzzle } from "@prisma/client";
import { z } from "zod";

import {
  loadMethodology,
  nextCalibrationItem,
  scoreCalibration,
  bandForRating,
  interfaceAffordancesFor,
  type BoardAffordances,
  type CalibrationEstimate,
  type CalibrationResponse,
  type CalibrationTrack,
  type MethodologyConfig,
  type NextCalibrationItem,
} from "@/methodology";
import { selectPuzzles } from "@/db/puzzles";
import { getTargetFocus } from "@/server/constraints";
import { expectedError } from "@/server/errors";
import { linkedSeedRating } from "@/lib/rating-snapshot";
import { formatPrefsSchema, type TargetFocus } from "@/lib/constraints";

type Db = Pick<
  PrismaClient,
  "assessment" | "chessProfileSnapshot" | "lichessPuzzle" | "constraintSet"
>;

// Legacy single-track responses have no track and belong to the first configured track.
export const calibrationResponseSchema = z.object({
  track: z.string().min(1).max(80).optional(),
  ratingShown: z.number().int(),
  correct: z.boolean(),
  puzzleId: z.string().max(40).optional(),
});
type StoredResponse = z.infer<typeof calibrationResponseSchema>;

const MAX_STORED_RESPONSES = 100;

/** What the browser sends when there is no account to read from. */
export const guestCalibrationSchema = z.object({
  responses: z.array(calibrationResponseSchema).max(MAX_STORED_RESPONSES),
  /** From a linked account. Null starts at the configured default. */
  startRating: z.number().finite().min(100).max(4000).nullable(),
});
export type GuestCalibration = z.infer<typeof guestCalibrationSchema>;

function parseResponses(stored: unknown): StoredResponse[] {
  const r = z.array(calibrationResponseSchema).safeParse(stored);
  return r.success ? r.data : [];
}

function responsesForTrack(
  all: StoredResponse[],
  trackId: string,
  firstTrackId: string,
): CalibrationResponse[] {
  return all
    .filter((r) => (r.track ?? firstTrackId) === trackId)
    .map((r) => ({ ratingShown: r.ratingShown, correct: r.correct }));
}

async function resolveStartRating(
  db: Db,
  userId: string,
  cfg: MethodologyConfig,
): Promise<number> {
  const [snapshots, constraintRow] = await Promise.all([
    db.chessProfileSnapshot.findMany({
      where: { userId },
      orderBy: { capturedAt: "desc" },
      select: { platform: true, ratings: true },
    }),
    db.constraintSet.findFirst({
      where: { userId, isCurrent: true },
      orderBy: { version: "desc" },
      select: { formatPrefs: true },
    }),
  ]);
  const prefs = formatPrefsSchema.safeParse(constraintRow?.formatPrefs);
  const latest = (platform: string) =>
    snapshots.find((snapshot) => snapshot.platform === platform)?.ratings;

  return (
    linkedSeedRating({
      lichessRatings: latest("lichess"),
      chesscomRatings: latest("chesscom"),
      primaryFormat: prefs.success ? (prefs.data.formats.at(-1) ?? null) : null,
    }) ?? cfg.assessment.calibration.startRating.value
  );
}

interface CalibrationTrackState {
  id: string;
  dimension: string;
  label: string;
  theme: string;
  completed: boolean;
  responseCount: number;
  next: NextCalibrationItem;
  estimate: CalibrationEstimate;
}

export interface CalibrationState {
  completed: boolean;
  maxItems: number;
  estimate: CalibrationEstimate;
  trackCount: number;
  /** Null when every track is complete. */
  activeTrack: CalibrationTrackState | null;
  activePuzzle: LichessPuzzle | null;
  affordances: BoardAffordances;
}

function buildTrackStates(
  cfg: MethodologyConfig,
  all: StoredResponse[],
  startRating: number,
): CalibrationTrackState[] {
  const tracks = cfg.assessment.tracks;
  const firstId = tracks[0]!.id;
  return tracks.map((t: CalibrationTrack): CalibrationTrackState => {
    const responses = responsesForTrack(all, t.id, firstId);
    const next = nextCalibrationItem({ responses, startRating }, cfg);
    return {
      id: t.id,
      dimension: t.dimension,
      label: t.label,
      theme: t.theme,
      completed: next.done,
      responseCount: responses.length,
      next,
      estimate: scoreCalibration({ responses }, cfg),
    };
  });
}

/** The same position every time the page loads, until it is answered. */
async function pickPuzzle(
  db: Pick<PrismaClient, "lichessPuzzle">,
  track: CalibrationTrackState,
  answered: readonly StoredResponse[],
  seed: string,
): Promise<LichessPuzzle | null> {
  const puzzles = await selectPuzzles(db, {
    theme: track.theme,
    ratingTarget: track.next.ratingTarget,
    count: 10,
    excludePuzzleIds: answered.flatMap((r) => (r.puzzleId ? [r.puzzleId] : [])),
  });
  let hash = 0;
  for (const char of seed + track.id + track.next.itemNumber) {
    hash = char.charCodeAt(0) + ((hash << 5) - hash);
  }
  return puzzles[Math.abs(hash) % puzzles.length] ?? null;
}

async function describeCalibration(
  db: Pick<PrismaClient, "lichessPuzzle">,
  cfg: MethodologyConfig,
  input: {
    responses: StoredResponse[];
    startRating: number;
    completed: boolean;
    targetFocus: TargetFocus;
    seed: string;
  },
): Promise<CalibrationState> {
  const tracks = buildTrackStates(cfg, input.responses, input.startRating);
  const primary = tracks[0]!;
  const activeTrack = input.completed
    ? null
    : (tracks.find((track) => !track.completed) ?? null);
  return {
    completed: input.completed,
    maxItems: cfg.assessment.calibration.maxItems.value,
    estimate: primary.estimate,
    trackCount: tracks.length,
    activeTrack,
    activePuzzle:
      activeTrack &&
      (await pickPuzzle(db, activeTrack, input.responses, input.seed)),
    affordances: interfaceAffordancesFor(
      {
        band: bandForRating(input.startRating, cfg),
        targetFocus: input.targetFocus,
      },
      cfg,
    ),
  };
}

export async function getCalibrationState(
  db: Db,
  userId: string,
): Promise<CalibrationState> {
  const row = await db.assessment.findUnique({ where: { userId } });
  // Existing assessments stay pinned to the methodology release that created them.
  const cfg = loadMethodology(row?.methodologyVersion ?? undefined);
  const [startRating, targetFocus] = await Promise.all([
    resolveStartRating(db, userId, cfg),
    getTargetFocus(db, userId),
  ]);
  return describeCalibration(db, cfg, {
    responses: parseResponses(row?.calibrationResponses),
    startRating,
    completed: Boolean(row?.completedAt),
    targetFocus,
    seed: userId,
  });
}

interface Answer {
  ratingShown: number;
  correct: boolean;
  puzzleId?: string;
}

/** Add the answer to the active track, which the server picks and the client confirms. */
function withAnswer(
  cfg: MethodologyConfig,
  previous: StoredResponse[],
  startRating: number,
  answer: Answer,
): StoredResponse[] {
  const active = buildTrackStates(cfg, previous, startRating).find(
    (track) => !track.completed,
  );
  if (!active) return previous;
  if (answer.ratingShown !== active.next.ratingTarget) {
    throw expectedError.conflict(
      "That calibration puzzle changed. Reload the calibration before submitting it.",
    );
  }
  return [
    ...previous,
    {
      track: active.id,
      ratingShown: active.next.ratingTarget,
      correct: answer.correct,
      puzzleId: answer.puzzleId,
    },
  ];
}

/** Append to the server-selected active track and return the refreshed state. */
export async function applyCalibrationResponse(
  db: Db,
  userId: string,
  answer: Answer,
  now: Date,
): Promise<CalibrationState> {
  const row = await db.assessment.findUnique({ where: { userId } });
  if (row?.completedAt) return getCalibrationState(db, userId);

  const cfg = loadMethodology(row?.methodologyVersion ?? undefined);
  const startRating = await resolveStartRating(db, userId, cfg);
  const all = withAnswer(
    cfg,
    parseResponses(row?.calibrationResponses),
    startRating,
    answer,
  );
  const after = buildTrackStates(cfg, all, startRating);

  const completion = after.every((t) => t.completed)
    ? {
        completedAt: now,
        tacticalRatingEstimate: after[0]!.estimate.tacticalRatingEstimate,
        uncertainty: after[0]!.estimate.uncertainty,
        // Snapshot evidence with each derived seed.
        derivedSkillSeed: after.map((t) => ({
          track: t.id,
          dimension: t.dimension,
          estimate: t.estimate.tacticalRatingEstimate,
          uncertainty: t.estimate.uncertainty,
          evidenceGrade: t.estimate.evidenceGrade,
          evidenceTier: t.estimate.evidenceTier,
          citationKey: t.estimate.citationKey,
          flag: t.estimate.flag ?? null,
          rationaleKey: t.estimate.rationaleKey,
          methodologyVersion: cfg.version,
        })) as unknown as Prisma.InputJsonValue,
      }
    : {};

  const data = {
    calibrationResponses: all as unknown as Prisma.InputJsonValue,
    methodologyVersion: cfg.version,
    ...completion,
  };
  await db.assessment.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });

  return getCalibrationState(db, userId);
}

/** The same calibration for a visitor. The browser keeps the responses. */
export async function getGuestCalibrationState(
  db: Pick<PrismaClient, "lichessPuzzle">,
  { responses, startRating }: GuestCalibration,
): Promise<CalibrationState & { guestResponses: StoredResponse[] }> {
  const cfg = loadMethodology();
  const start = startRating ?? cfg.assessment.calibration.startRating.value;
  return {
    ...(await describeCalibration(db, cfg, {
      responses,
      startRating: start,
      completed: buildTrackStates(cfg, responses, start).every(
        (track) => track.completed,
      ),
      targetFocus: "online",
      seed: "guest",
    })),
    guestResponses: responses,
  };
}

export async function applyGuestCalibrationResponse(
  db: Pick<PrismaClient, "lichessPuzzle">,
  guest: GuestCalibration,
  answer: Answer,
): Promise<CalibrationState & { guestResponses: StoredResponse[] }> {
  const cfg = loadMethodology();
  const start =
    guest.startRating ?? cfg.assessment.calibration.startRating.value;
  return getGuestCalibrationState(db, {
    ...guest,
    responses: withAnswer(cfg, guest.responses, start, answer),
  });
}
