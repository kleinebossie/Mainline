// Which game to review next, and what to ask about it. Shared by accounts and visitors;
// the two only differ in where the games and the past reviews are stored.

import { z } from "zod";

import {
  applySuccessBiasTiebreak,
  calculateTargetCount,
  calculateUsedReviewMinutes,
  isAnalysisBlockComplete,
  selectAnalysisQueue,
} from "@/engine/interactive/analysis-queue";
import {
  MAX_ANALYSIS_DURATION_SECONDS,
  rawGameFeaturesSchema,
  type RawGameFeatures,
} from "@/lib/raw-features";
import {
  analysisPromptFor,
  analysisPromptRungFor,
  analysisRecallWhy,
  analysisReviewThresholds,
  bandForRating,
  gameAnalysisProtocol,
  gameSelectionRatioFor,
  rationaleFor,
  type MethodologyConfig,
} from "@/methodology";

const RATIONALE_KEYS = {
  engineDelay: "analysis_engine_delay",
  tolerance: "analysis_guess_tolerance",
  filter: "analysis_rpl_filter",
  schedule: "analysis_srs_puzzle",
} as const;

export interface ReviewCandidate {
  id: string;
  playedAtMs: number | null;
  result: string | null;
  scanned: boolean;
}

export function averageReviewMinutes(cfg: MethodologyConfig): number {
  return (
    cfg.activities.find((activity) => activity.id === "analyse_own_games")
      ?.estMinutes.value ?? 0
  );
}

/** Scanned games come first. An unscanned game is still better than an empty block. */
export function planReviewQueue(
  input: {
    budgetMinutes: number | null;
    /** Reviews finished since the start of the block's day. */
    reviews: readonly { durationSeconds?: number | null }[];
    candidates: readonly ReviewCandidate[];
    playingRating: number;
    /** The block is already done or skipped on Today. */
    closed: boolean;
    now: number;
  },
  cfg: MethodologyConfig,
) {
  const average = averageReviewMinutes(cfg);
  const budgetMinutes = input.budgetMinutes || average;
  const targetCount = calculateTargetCount(budgetMinutes, average);
  const completed = input.reviews.length;
  const usedMinutes = calculateUsedReviewMinutes(input.reviews, average);

  const order = (candidates: readonly ReviewCandidate[]) =>
    selectAnalysisQueue(candidates, input.now, analysisReviewThresholds(cfg));
  const ratio = gameSelectionRatioFor(
    bandForRating(input.playingRating, cfg),
    cfg,
  );
  const scanned = order(input.candidates.filter((game) => game.scanned));
  const [next] = [
    // The win and loss mix only breaks ties between games of the same day.
    ...(ratio
      ? applySuccessBiasTiebreak(scanned, ratio.winPct / 100)
      : scanned),
    ...order(input.candidates.filter((game) => !game.scanned)),
  ];
  return {
    completed,
    targetCount,
    finished: isAnalysisBlockComplete(
      completed,
      usedMinutes,
      targetCount,
      budgetMinutes,
    ),
    closed: input.closed,
    nextGameId: next?.id ?? null,
  };
}

/** The positions to replay, the opening question, and the reasons behind the steps. */
export function describeReview(
  game: {
    id: string;
    pgn: string;
    playedAt: Date | null;
    result: string | null;
    color: string | null;
    rawFeatures: RawGameFeatures | null;
  },
  playingRating: number,
  now: number,
  cfg: MethodologyConfig,
) {
  const { criticalMoments, revealAfterMisses } = gameAnalysisProtocol(
    { ...game, userRatingAtGame: playingRating },
    bandForRating(playingRating, cfg),
    cfg,
  );
  const ageMs = game.playedAt ? now - game.playedAt.getTime() : null;
  const source = (key: string) =>
    cfg.evidenceLedger.find((entry) => entry.key === key)?.source ?? null;
  const explain = (key: string) => {
    const { value, grade, tier, citationKey, soften, flag } = rationaleFor(
      key,
      cfg,
    );
    return {
      rationaleText: value,
      evidenceGrade: grade,
      evidenceTier: tier,
      citationKey,
      citationSource: source(citationKey),
      soften,
      flag,
    };
  };
  const recall = analysisRecallWhy(cfg);
  return {
    // A move without its position cannot be replayed on a board.
    moments: criticalMoments.flatMap(({ fen, ...moment }) =>
      fen ? [{ ...moment, fen }] : [],
    ),
    revealAfterMisses,
    prompt: analysisPromptFor(analysisPromptRungFor(ageMs, cfg), cfg).value,
    why: {
      recall: {
        rationaleText: recall.value,
        evidenceGrade: recall.grade,
        evidenceTier: recall.tier,
        citationKey: recall.citationKey,
        citationSource: source(recall.citationKey),
        soften: true,
        flag: recall.flag,
      },
      engineDelay: explain(RATIONALE_KEYS.engineDelay),
      tolerance: explain(RATIONALE_KEYS.tolerance),
      filter: explain(RATIONALE_KEYS.filter),
      schedule: explain(RATIONALE_KEYS.schedule),
    },
  };
}
export type GameReview = ReturnType<typeof describeReview>;

const ratingSchema = z.number().finite().min(0).max(5000).nullable();

export const guestReviewInputSchema = z.object({
  id: z.string().min(1).max(191),
  pgn: z.string().min(1).max(100_000),
  playedAt: z.coerce.date().nullable(),
  result: z.string().max(20).nullable(),
  color: z.enum(["w", "b"]).nullable(),
  rawFeatures: rawGameFeaturesSchema,
  /** The rating in this game, else the best guess for the player. */
  playingRating: ratingSchema,
});

export const guestReviewQueueInputSchema = z.object({
  budgetMinutes: z.number().finite().min(0).max(1440).nullable(),
  reviews: z
    .array(
      z.object({
        durationSeconds: z
          .number()
          .min(0)
          .max(MAX_ANALYSIS_DURATION_SECONDS)
          .nullable(),
      }),
    )
    .max(100),
  candidates: z
    .array(
      z.object({
        id: z.string().min(1).max(191),
        playedAtMs: z.number().finite().nullable(),
        result: z.string().max(20).nullable(),
        scanned: z.boolean(),
      }),
    )
    .max(500),
  playingRating: ratingSchema,
  closed: z.boolean(),
});
