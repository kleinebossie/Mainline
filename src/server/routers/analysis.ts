import { z } from "zod";
import { Prisma } from "@prisma/client";

import {
  gamesNeedingAnalysis,
  saveAnalysisResult,
  unreviewedGames,
  userOwnsGame,
} from "@/db/analysis";
import {
  MAX_ANALYSIS_DURATION_SECONDS,
  rawGameFeaturesSchema,
} from "@/lib/raw-features";
import { fsrsStateSchema } from "@/lib/tracker";
import {
  analysisReviewThresholds,
  loadMethodology,
  gradeFromOutcome,
  scheduleReview,
} from "@/methodology";
import { resolvePlayingRating } from "@/server/profile";
import { gameIdentity } from "@/server/game-identity";
import { platformGameUrl } from "@/integrations/catalog";
import { systemClock } from "@/lib/clock";
import { describeReview, planReviewQueue } from "@/server/game-review";
import { startOfDayUTC } from "@/server/program";
import { protectedProcedure, publicProcedure, router } from "@/server/trpc";
import { lichessAdapter } from "@/integrations/lichess/adapter";
import { chessComAdapter } from "@/integrations/chesscom/adapter";
import type { ImportedGameInput } from "@/integrations/adapter";
import { expectedError } from "@/server/errors";
import { assertGuestAllowance } from "@/server/guest-rate-limit";
import { GAME_ANALYSED_ACTIVITY_EVENT_TYPE } from "@/lib/tracker";

export const MAX_SESSION_OUTCOMES = 80;
const MAX_REFLECTION_NOTE_LENGTH = 4_000;
const GUEST_GAME_LIMIT = 30;

const libraryGameSelect = {
  id: true,
  platform: true,
  playedAt: true,
  color: true,
  result: true,
  timeControl: true,
  opening: true,
  opponentRating: true,
  userRatingAtGame: true,
  pgn: true,
  analysis: { select: { id: true } },
} as const;

const analysisOutcomeSchema = z
  .object({
    ply: z.number().int(),
    correct: z.boolean(),
    bestUci: z.string().min(1).max(16).optional(),
  })
  .strict();

const analysisOutcomesSchema = z
  .array(analysisOutcomeSchema)
  .max(MAX_SESSION_OUTCOMES)
  .superRefine((outcomes, ctx) => {
    const seen = new Set<number>();
    for (const [index, outcome] of outcomes.entries()) {
      if (seen.has(outcome.ply)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Each reviewed ply may appear only once.",
          path: [index, "ply"],
        });
      }
      seen.add(outcome.ply);
    }
  });

export const analysisSessionInputSchema = z
  .object({
    gameId: z.string().min(1).max(191),
    requestId: z.string().uuid(),
    reflectionNote: z.string().max(MAX_REFLECTION_NOTE_LENGTH),
    outcomes: analysisOutcomesSchema,
    durationSeconds: z
      .number()
      .int()
      .min(0)
      .max(MAX_ANALYSIS_DURATION_SECONDS)
      .optional(),
  })
  .strict();

/** Enough recent games to order a block by. */
const QUEUE_WINDOW = 12;
const blockBudgetSchema = z.object({
  budgetMinutes: z.number().positive().optional(),
  estMinutes: z.number().positive().optional(),
});
const reviewDurationSchema = z.object({ durationSeconds: z.number() });

const savedAnalysisSessionPayloadSchema = z
  .object({
    gameId: z.string(),
    scheduledCount: z.number().int().nonnegative(),
  })
  .passthrough();

function repeatedSessionResult(payload: Prisma.JsonValue, gameId: string) {
  const saved = savedAnalysisSessionPayloadSchema.safeParse(payload);
  if (!saved.success || saved.data.gameId !== gameId) {
    throw expectedError.conflict(
      "This save request was already used. Reload the review and try again.",
    );
  }
  return {
    success: true as const,
    scheduledCount: saved.data.scheduledCount,
  };
}

export const analysisRouter = router({
  save: protectedProcedure
    .input(
      z.object({
        gameId: z.string().min(1).max(191),
        engineVersion: z.string().min(1).max(64),
        depth: z.number().int().min(1).max(64),
        rawFeatures: rawGameFeaturesSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { userId } = ctx;
      const owns = await userOwnsGame(ctx.prisma, userId, input.gameId);
      if (!owns) {
        throw expectedError.notFound("Game does not exist.");
      }
      await saveAnalysisResult(ctx.prisma, {
        gameId: input.gameId,
        engineVersion: input.engineVersion,
        depth: input.depth,
        rawFeatures: input.rawFeatures,
      });
      return { saved: true as const };
    }),

  /** The next game for one analysis block, and how far the block is. */
  queue: protectedProcedure
    .input(z.object({ programItemId: z.string().min(1).max(191) }))
    .query(async ({ ctx, input }) => {
      const { userId } = ctx;
      const item = await ctx.prisma.programItem.findFirst({
        where: {
          id: input.programItemId,
          activityType: "analyse",
          program: { userId },
        },
        select: { params: true, date: true, status: true },
      });
      if (!item) {
        throw expectedError.notFound(
          "That analysis block does not exist. Return to Today for your current session.",
        );
      }
      const cfg = loadMethodology();
      const [events, scanned, unscanned, playingRating] = await Promise.all([
        ctx.prisma.activityEvent.findMany({
          where: {
            userId,
            type: GAME_ANALYSED_ACTIVITY_EVENT_TYPE,
            occurredAt: { gte: startOfDayUTC(item.date.getTime()) },
          },
          select: { payload: true },
        }),
        unreviewedGames(ctx.prisma, userId, QUEUE_WINDOW),
        gamesNeedingAnalysis(ctx.prisma, userId, 1),
        resolvePlayingRating(ctx.prisma, userId, cfg),
      ]);
      const params = blockBudgetSchema.safeParse(item.params);
      const candidate = (
        game: { id: string; playedAt: Date | null; result: string | null },
        isScanned: boolean,
      ) => ({
        id: game.id,
        playedAtMs: game.playedAt?.getTime() ?? null,
        result: game.result,
        scanned: isScanned,
      });
      return planReviewQueue(
        {
          budgetMinutes: params.success
            ? (params.data.budgetMinutes ?? params.data.estMinutes ?? null)
            : null,
          reviews: events.map((event) => {
            const payload = reviewDurationSchema.safeParse(event.payload);
            return {
              durationSeconds: payload.success
                ? payload.data.durationSeconds
                : null,
            };
          }),
          candidates: [
            ...scanned.map((game) => candidate(game, true)),
            ...unscanned.map((game) => candidate(game, false)),
          ],
          playingRating,
          closed: item.status !== "pending",
          now: systemClock.now(),
        },
        cfg,
      );
    }),

  // Quiet nudge source (TEMP_ANALYSIS_QUEUE_PLAN §7 item 3): true while any unreviewed
  // scanned game is younger than the fresh window. Derived on demand; no persistence.
  freshness: protectedProcedure.query(async ({ ctx }) => {
    const { userId } = ctx;
    const cfg = loadMethodology();
    const { freshWindowMs } = analysisReviewThresholds(cfg);
    const games = await unreviewedGames(ctx.prisma, userId, 20);
    const nowMs = systemClock.now();
    return {
      hasFreshUnreviewed: games.some((game) => {
        if (!game.playedAt) return false;
        const ageMs = nowMs - game.playedAt.getTime();
        return ageMs >= 0 && ageMs < freshWindowMs;
      }),
    };
  }),

  library: protectedProcedure.query(async ({ ctx }) => {
    const { userId } = ctx;
    const [platformGames, manualGames] = await Promise.all([
      ctx.prisma.importedGame.findMany({
        where: { userId, source: { not: "manual" } },
        orderBy: [
          { playedAt: { sort: "desc", nulls: "last" } },
          { importedAt: "desc" },
        ],
        take: 60,
        select: libraryGameSelect,
      }),
      ctx.prisma.importedGame.findMany({
        where: { userId, source: "manual" },
        orderBy: { importedAt: "desc" },
        take: 60,
        select: libraryGameSelect,
      }),
    ]);

    const games = [...manualGames, ...platformGames].sort(
      (a, b) => (b.playedAt?.getTime() ?? 0) - (a.playedAt?.getTime() ?? 0),
    );
    return {
      games: games.map((g) => {
        const id = gameIdentity(g.pgn, g.color);
        return {
          id: g.id,
          platform: g.platform,
          playedAt: g.playedAt,
          color: g.color,
          result: g.result,
          timeControl: g.timeControl,
          opening: g.opening,
          opponent: id.opponent ?? id.black ?? id.white ?? null,
          event: id.event ?? null,
          opponentRating: g.opponentRating,
          you: id.you ?? null,
          userRating: g.userRatingAtGame,
          analyzed: g.analysis !== null,
          pgn: g.pgn,
        };
      }),
    };
  }),

  fetchGuestGames: publicProcedure
    .input(
      z.object({
        platform: z.enum(["lichess", "chesscom"]),
        username: z.string().trim().min(1).max(50),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertGuestAllowance(ctx, "platform");
      const adapter =
        input.platform === "lichess" ? lichessAdapter : chessComAdapter;
      let games: ImportedGameInput[];
      try {
        games = await adapter.fetchGames(
          { platform: input.platform, externalUsername: input.username },
          undefined,
          GUEST_GAME_LIMIT,
        );
      } catch (error) {
        const site = input.platform === "lichess" ? "Lichess" : "Chess.com";
        throw expectedError.upstreamUnavailable(
          `${site} did not send your games. Wait a minute, then try again.`,
          error,
        );
      }
      return games.map((g) => {
        const id = gameIdentity(g.pgn, g.color ?? null);
        return {
          id: g.externalGameId,
          platform: input.platform,
          playedAt: g.playedAt ? new Date(g.playedAt).toISOString() : null,
          color: g.color ?? null,
          result: g.result ?? null,
          timeControl: g.timeControl ?? null,
          opening: g.opening ?? null,
          opponentRating: g.opponentRating ?? null,
          userRatingAtGame: g.userRatingAtGame ?? null,
          pgn: g.pgn,
          opponent: id.opponent ?? id.black ?? id.white ?? "Opponent",
          event: id.event ?? null,
          you: input.username,
          analyzed: false,
        };
      });
    }),

  /** One game and its review. `review` is null until the browser has scanned the game. */
  session: protectedProcedure
    .input(z.object({ gameId: z.string().min(1).max(191) }))
    .query(async ({ ctx, input }) => {
      const game = await ctx.prisma.importedGame.findFirst({
        where: { id: input.gameId, userId: ctx.userId },
        include: { analysis: true },
      });
      if (!game) {
        throw expectedError.notFound(
          "That game is no longer in your library. Return to Analysis and choose another game.",
        );
      }
      const cfg = loadMethodology();
      const features = rawGameFeaturesSchema.safeParse(
        game.analysis?.rawFeatures,
      );
      return {
        game: {
          id: game.id,
          pgn: game.pgn,
          playedAt: game.playedAt,
          result: game.result,
          color: game.color,
          platform: game.platform,
          opponent: gameIdentity(game.pgn, game.color).opponent ?? null,
          url: platformGameUrl(game.platform, game.externalGameId),
        },
        review: features.success
          ? describeReview(
              { ...game, rawFeatures: features.data },
              // Playing strength sets the analysis band, never the puzzle rating.
              await resolvePlayingRating(
                ctx.prisma,
                ctx.userId,
                cfg,
                game.userRatingAtGame,
              ),
              systemClock.now(),
              cfg,
            )
          : null,
      };
    }),

  saveSession: protectedProcedure
    .input(analysisSessionInputSchema)
    .mutation(async ({ ctx, input }) => {
      const { userId } = ctx;

      const existingEvent = await ctx.prisma.activityEvent.findUnique({
        where: {
          userId_requestId: {
            userId,
            requestId: input.requestId,
          },
        },
        select: { payload: true },
      });
      if (existingEvent) {
        return repeatedSessionResult(existingEvent.payload, input.gameId);
      }

      const owns = await userOwnsGame(ctx.prisma, userId, input.gameId);
      if (!owns) {
        throw expectedError.notFound(
          "That game is no longer in your library. Return to Analysis and choose another game.",
        );
      }

      const game = await ctx.prisma.importedGame.findUnique({
        where: { id: input.gameId },
        include: { analysis: true },
      });
      if (!game || !game.analysis) {
        throw expectedError.notFound(
          "This game has no saved analysis. Return to Analysis and scan it again.",
        );
      }

      const rawFeatures = rawGameFeaturesSchema.parse(
        game.analysis.rawFeatures,
      );
      const analysedPlies = new Set(
        rawFeatures.moveEvals.map((move) => move.ply),
      );
      if (input.outcomes.some((outcome) => !analysedPlies.has(outcome.ply))) {
        throw expectedError.badRequest(
          "The review contains a position that is not in the saved analysis.",
        );
      }

      const blundersByPly = new Map(
        rawFeatures.blunders.map((blunder) => [blunder.ply, blunder]),
      );
      const schedulableOutcomes = input.outcomes.flatMap((outcome) => {
        const blunder = blundersByPly.get(outcome.ply);
        return blunder && outcome.bestUci ? [{ outcome, blunder }] : [];
      });
      const cfg = loadMethodology();
      const now = systemClock.now();

      try {
        return await ctx.prisma.$transaction(async (tx) => {
          await tx.activityEvent.create({
            data: {
              userId,
              requestId: input.requestId,
              type: GAME_ANALYSED_ACTIVITY_EVENT_TYPE,
              occurredAt: new Date(now),
              payload: {
                gameId: input.gameId,
                reflectionNote: input.reflectionNote,
                outcomes: input.outcomes,
                scheduledCount: schedulableOutcomes.length,
                ...(input.durationSeconds !== undefined
                  ? { durationSeconds: input.durationSeconds }
                  : {}),
              } as unknown as Prisma.InputJsonValue,
              source: "user",
            },
          });

          for (const { outcome, blunder } of schedulableOutcomes) {
            const sourceRef = `blunder:${input.gameId}:${outcome.ply}`;
            const item = await tx.practiceItem.upsert({
              where: {
                userId_sourceRef: {
                  userId,
                  sourceRef,
                },
              },
              create: {
                userId,
                kind: "blunder_drill",
                fen: blunder.fen,
                solutionLine: [outcome.bestUci!],
                sourceRef,
              },
              update: {
                fen: blunder.fen,
                solutionLine: [outcome.bestUci!],
              },
            });

            const itemType = "blunder_drill";
            const itemRef = item.id;
            const existing = await tx.scheduleState.findUnique({
              where: {
                userId_itemType_itemRef: {
                  userId,
                  itemType,
                  itemRef,
                },
              },
            });
            const fsrsState = existing
              ? fsrsStateSchema.parse(existing.fsrsState)
              : null;
            const grade = gradeFromOutcome({ correct: outcome.correct }, cfg);
            const { newState } = scheduleReview({ grade, fsrsState, now }, cfg);

            await tx.scheduleState.upsert({
              where: {
                userId_itemType_itemRef: {
                  userId,
                  itemType,
                  itemRef,
                },
              },
              create: {
                userId,
                itemType,
                itemRef,
                fsrsState: newState as unknown as Prisma.InputJsonValue,
                due: new Date(newState.due),
                lastGrade: grade,
                source: "drill",
              },
              update: {
                fsrsState: newState as unknown as Prisma.InputJsonValue,
                due: new Date(newState.due),
                lastGrade: grade,
              },
            });
          }

          return {
            success: true as const,
            scheduledCount: schedulableOutcomes.length,
          };
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          const repeated = await ctx.prisma.activityEvent.findUnique({
            where: {
              userId_requestId: {
                userId,
                requestId: input.requestId,
              },
            },
            select: { payload: true },
          });
          if (repeated) {
            return repeatedSessionResult(repeated.payload, input.gameId);
          }
        }
        throw error;
      }
    }),
});
