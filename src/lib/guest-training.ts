// The contract between a browser that trains without an account and the server that plans
// for it. The browser owns the history and sends it with each request. Nothing is stored.

import { z } from "zod";

import {
  CHESS_FORMATS,
  constraintsInputSchema,
  minutesPerDaySchema,
  TARGET_FOCUSES,
} from "@/lib/constraints";
import { rawGameFeaturesSchema } from "@/lib/raw-features";

/** Oldest attempts fall off. By then the level and the reviews no longer need them. */
export const MAX_GUEST_ATTEMPTS = 500;
export const MAX_GUEST_FEATURES = 20;

const refSchema = z.string().min(1).max(120);

export const guestAttemptSchema = z
  .object({
    kind: z.enum(["puzzle", "endgame"]),
    ref: refSchema,
    correct: z.boolean(),
    solveTimeMs: z.number().finite().nonnegative().optional(),
    at: z.number().int().nonnegative(),
  })
  .strict();
export type GuestAttempt = z.infer<typeof guestAttemptSchema>;

const attemptsSchema = z.array(guestAttemptSchema).max(MAX_GUEST_ATTEMPTS);
const startRatingSchema = z.number().finite().min(100).max(4000).nullable();

/** The generated parameters the trainer needs back to fill a block. */
export const guestBlockParamsSchema = z.object({
  theme: z.string().max(80).nullable().default(null),
  themes: z.array(z.string().min(1).max(80)).max(20).optional(),
  track: z.enum(["pattern", "calculation"]).nullable().default(null),
  targetRating: z.number().finite().min(0).max(4000).optional(),
  count: z.number().int().min(1).max(100).optional(),
  structure: z.enum(["blocked", "clustered", "interleaved"]).optional(),
});

const closedBlockSchema = z.object({
  activityId: z.string().min(1).max(80),
  activityType: z.string().min(1).max(80),
  params: guestBlockParamsSchema.passthrough(),
  dueItemRefs: z.array(refSchema).max(100).default([]),
});

export const guestPlanInputSchema = z.object({
  startRating: startRatingSchema,
  minutesPerDay: minutesPerDaySchema,
  formats: z.array(z.enum(CHESS_FORMATS)).max(CHESS_FORMATS.length),
  ownedRefs: z.array(z.string().min(1).max(200)).max(200).default([]),
  platform: z.enum(["lichess", "chesscom"]).nullable().default(null),
  attempts: attemptsSchema,
  /** Raw measurements of games scanned in this browser. */
  features: z.array(rawGameFeaturesSchema).max(MAX_GUEST_FEATURES).default([]),
  hasUnreviewedGames: z.boolean(),
  /** Blocks finished or skipped today, so a new time budget only replans the rest. */
  closedBlocks: z.array(closedBlockSchema).max(30).default([]),
});
export type GuestPlanInput = z.input<typeof guestPlanInputSchema>;

export const guestBlockInputSchema = z.object({
  activityType: z.enum(["puzzle_theme", "spaced_review", "endgame_drill"]),
  params: guestBlockParamsSchema,
  dueItemRefs: z.array(refSchema).max(100).default([]),
  level: z.number().finite().min(0).max(4000),
  targetFocus: z.enum(TARGET_FOCUSES).default("online"),
  /** Positions of this block that already have a result. */
  attemptedRefs: z.array(refSchema).max(200).default([]),
  /** Positions seen in earlier blocks. */
  seenRefs: z.array(refSchema).max(MAX_GUEST_ATTEMPTS).default([]),
});
export type GuestBlockInput = z.input<typeof guestBlockInputSchema>;

export const guestConnectionSchema = z.object({
  platform: z.enum(["lichess", "chesscom"]),
  externalUsername: z.string().trim().min(1).max(50),
  ratings: z
    .record(
      z.string().max(40),
      z.object({
        rating: z.number().finite().min(0).max(5000),
        rd: z.number().finite().nonnegative().nullish(),
        games: z.number().finite().nonnegative().nullish(),
      }),
    )
    .catch({}),
});

/** What a new account takes over from the browser. */
export const guestMigrationInputSchema = z.object({
  constraints: constraintsInputSchema.nullable(),
  calibration: z
    .object({ uncertainty: z.number().finite().min(0).max(2000) })
    .nullable(),
  startRating: startRatingSchema,
  connections: z.array(guestConnectionSchema).max(2),
  attempts: attemptsSchema,
  closedBlocks: z
    .array(closedBlockSchema.extend({ status: z.enum(["done", "skipped"]) }))
    .max(30),
});
export type GuestMigrationInput = z.input<typeof guestMigrationInputSchema>;
