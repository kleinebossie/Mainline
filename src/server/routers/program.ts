// Program transport only. Graded logic remains in Engine and methodology functions.

import { z } from "zod";
import type { LichessPuzzle } from "@prisma/client";

import {
  generateAndSaveProgram,
  getGameSignals,
  getTodayProgram,
  paramsOf,
  prepareProgram,
  toTodayItem,
} from "@/server/program";
import { resolveTacticalRating } from "@/server/profile";
import { protectedProcedure, publicProcedure, router } from "@/server/trpc";
import {
  loadMethodology,
  bandForRating,
  expectationForBand,
  interfaceAffordancesFor,
  rationaleFor,
  redoFlowPolicy,
} from "@/methodology";
import { selectBlockPuzzles } from "@/server/puzzle-block";
import { findPracticeItemsByIds } from "@/db/practice";
import { getTargetFocus } from "@/server/constraints";
import { lookupTablebase } from "@/server/tablebase";
import {
  getWeeklyFocus,
  recommendationForPersistedFocus,
  selectPersistedFocusChoice,
} from "@/server/weekly-focus";
import {
  getForecast,
  getAvailabilityOverrides,
  getProgramRevisions,
  getWeeklyAvailability,
  hasStartedToday,
  refreshForecast,
  removeAvailabilityOverride,
  saveAvailabilityOverride,
  saveWeeklyAvailability,
} from "@/server/program-forecast";
import {
  availabilityOverrideInputSchema,
  programRevisionPageInputSchema,
  programRevisionPageSchema,
  weeklyAvailabilityInputSchema,
} from "@/lib/program-forecast";
import {
  programHistoryInputSchema,
  programHistoryPageSchema,
} from "@/lib/program-history";
import { getProgramHistory } from "@/server/program-history";
import { expectedError } from "@/server/errors";

/** Normalized position for the board trainer. */
interface Solvable {
  id: string;
  kind: "puzzle" | "blunder_drill" | "endgame";
  fen: string;
  // Puzzle lines include the opponent's setup move; drill lines start with the user move.
  // Endgames have no fixed line.
  line: string[];
  rating: number | null;
  themes: string[];
  objective?: "win" | "draw";
  label?: string;
}

/** Older attempts may repeat. By then the position is effectively new again. */
const MAX_EXCLUDED_PUZZLES = 2000;

function attemptedRef(payload: unknown): string[] {
  const { puzzleId, practiceItemId } = (payload ?? {}) as {
    puzzleId?: unknown;
    practiceItemId?: unknown;
  };
  const ref = puzzleId ?? practiceItemId;
  return typeof ref === "string" ? [ref] : [];
}

function toPuzzleSolvable(p: LichessPuzzle): Solvable {
  return {
    id: p.puzzleId,
    kind: "puzzle",
    fen: p.fen,
    line: p.moves.trim().length > 0 ? p.moves.trim().split(/\s+/) : [],
    rating: p.rating,
    themes: p.themes,
  };
}

export const programRouter = router({
  getToday: publicProcedure.query(async ({ ctx }) => {
    const userId = ctx.session?.user?.id;
    if (!userId) return null;
    return getTodayProgram(ctx.prisma, userId);
  }),

  getTrainItem: publicProcedure
    .input(z.object({ programItemId: z.string() }))
    .query(async ({ ctx, input }) => {
      const userId = ctx.session?.user?.id;
      if (!userId) return null;

      const item = await ctx.prisma.programItem.findUnique({
        where: { id: input.programItemId },
        include: {
          program: {
            include: {
              items: {
                orderBy: { orderIndex: "asc" },
                include: { resourceRef: true },
              },
            },
          },
          resourceRef: true,
        },
      });

      if (!item || item.program.userId !== userId) {
        throw expectedError.notFound(
          "This training block is no longer in your plan. Return to Today for the latest session.",
        );
      }

      // Historic items must render under the version that generated them.
      const cfg = loadMethodology(item.program.methodologyVersion);

      const params = paramsOf(item.params);
      const theme = params.theme ?? null;
      const targetRating = params.targetRating ?? 1500;
      const count = params.count ?? 5;

      let solvables: Solvable[] = [];

      if (item.activityType === "blunder_drill") {
        const refs = params.dueItemRefs ?? [];
        const items = await findPracticeItemsByIds(
          ctx.prisma,
          userId,
          refs,
        );
        const order = new Map(refs.map((id, idx) => [id, idx]));
        solvables = items
          .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
          .map((pi) => ({
            id: pi.id,
            kind: "blunder_drill" as const,
            fen: pi.fen,
            line: pi.solutionLine,
            rating: null,
            themes: [],
          }));
      } else if (item.activityType === "endgame_drill") {
        // Resolve each objective from the methodology release that generated the item.
        const curriculumById = new Map(
          Object.values(cfg.endgameCurriculum.positionsByBand)
            .flat()
            .map((pos) => [pos.id, pos]),
        );
        const refs = params.dueItemRefs ?? [];
        const items = await findPracticeItemsByIds(
          ctx.prisma,
          userId,
          refs,
        );
        const order = new Map(refs.map((id, idx) => [id, idx]));
        solvables = items
          .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
          .map((pi) => {
            const pos = pi.methodologyKey
              ? curriculumById.get(pi.methodologyKey)
              : undefined;
            return {
              id: pi.id,
              kind: "endgame" as const,
              fen: pi.fen,
              line: [],
              rating: null,
              themes: [],
              objective: pos?.objective.value ?? "win",
              label: pos?.label ?? "Endgame",
            };
          });
      } else if (item.activityType === "spaced_review") {
        const dueIds = params.dueItemRefs ?? [];
        if (dueIds.length > 0) {
          const puzzles = await ctx.prisma.lichessPuzzle.findMany({
            where: { puzzleId: { in: dueIds } },
          });
          const orderMap = new Map<string, number>(
            dueIds.map((id: string, idx: number) => [id, idx]),
          );
          solvables = puzzles
            .sort(
              (a, b) =>
                (orderMap.get(a.puzzleId) ?? 0) -
                (orderMap.get(b.puzzleId) ?? 0),
            )
            .map(toPuzzleSolvable);
        }
      } else if (item.activityType !== "puzzle_theme") {
        throw expectedError.badRequest(
          "This activity does not open in the board trainer. Return to Today to start it.",
        );
      } else {
        // Attempts from this block stay eligible here, so a reload rebuilds the same block.
        const earlier = await ctx.prisma.activityEvent.findMany({
          where: {
            userId,
            type: "puzzle_attempt",
            OR: [
              { programItemId: null },
              { programItemId: { not: item.id } },
            ],
          },
          select: { payload: true },
          orderBy: { occurredAt: "desc" },
          take: MAX_EXCLUDED_PUZZLES,
        });
        const puzzles = await selectBlockPuzzles(ctx.prisma, {
          theme,
          themes: params.themes,
          structure: params.structure,
          targetRating,
          count,
          excludePuzzleIds: earlier.flatMap((event) =>
            attemptedRef(event.payload),
          ),
        });
        solvables = puzzles.map(toPuzzleSolvable);
      }

      const attempted = new Set(
        (
          await ctx.prisma.activityEvent.findMany({
            where: {
              userId,
              programItemId: item.id,
              type: { in: ["puzzle_attempt", "drill_done"] },
            },
            select: { payload: true },
          })
        ).flatMap((event) => attemptedRef(event.payload)),
      );
      const total = solvables.length;
      solvables = solvables.filter((solvable) => !attempted.has(solvable.id));

      const dimLabels = new Map(cfg.dimensions.map((d) => [d.id, d.label]));
      const ledger = new Map(cfg.evidenceLedger.map((l) => [l.key, l.source]));
      // Board-trainer items never need an external play platform.
      const todayItem = toTodayItem(item, cfg, dimLabels, ledger, null);

      const user = await ctx.prisma.user.findUnique({
        where: { id: userId },
        select: { primaryPlatform: true },
      });
      const primaryPlatform = user?.primaryPlatform ?? null;

      const allProgramItems = item.program.items.map((it) =>
        toTodayItem(it, cfg, dimLabels, ledger, primaryPlatform),
      );
      const currentProgramIdx = allProgramItems.findIndex(
        (it) => it.id === item.id,
      );
      const nextTodayItem =
        allProgramItems
          .slice(currentProgramIdx + 1)
          .find((it) => it.status !== "done" && it.status !== "skipped") ??
        null;

      const nextItem = nextTodayItem
        ? {
            id: nextTodayItem.id,
            orderIndex: nextTodayItem.orderIndex,
            label: nextTodayItem.label,
            url: nextTodayItem.url,
            externalUrl: nextTodayItem.externalUrl,
            delivery: nextTodayItem.delivery,
            activityType: nextTodayItem.activityType,
            estMinutes: nextTodayItem.estMinutes,
          }
        : null;

      const tacticalRating = await resolveTacticalRating(
        ctx.prisma,
        userId,
        cfg,
      );
      const band = bandForRating(tacticalRating, cfg);
      const targetFocus = await getTargetFocus(ctx.prisma, userId);
      const affordances = interfaceAffordancesFor({ band, targetFocus }, cfg);
      const restrictionRationale = affordances.restricted
        ? rationaleFor(affordances.restrictionRationaleKey, cfg)
        : null;

      // Retest timing, hints, and rationale stay pinned to the item's methodology release.
      const retest = rationaleFor("redo_retest", cfg);
      const redoPolicy = redoFlowPolicy(cfg);
      const hintSource = cfg.evidenceLedger.find(
        (entry) => entry.key === redoPolicy.hint.citationKey,
      )?.source;
      const redoFlow = {
        retestDelaySec: redoPolicy.retestDelaySec,
        hint: {
          ...redoPolicy.hint,
          citationSource: hintSource ?? redoPolicy.hint.citationKey,
        },
        rationale: {
          value: retest.value,
          grade: retest.grade,
          tier: retest.tier,
        },
      };

      return {
        item: todayItem,
        solvables,
        /** Positions of this block that already have a saved result. */
        attemptedCount: total - solvables.length,
        affordances,
        restrictionRationale,
        redoFlow,
        nextItem,
      };
    }),

  gameSignals: publicProcedure.query(async ({ ctx }) => {
    const userId = ctx.session?.user?.id;
    if (!userId) return null;
    return getGameSignals(ctx.prisma, userId);
  }),

  generate: protectedProcedure.mutation(async ({ ctx }) => {
    await generateAndSaveProgram(ctx.prisma, ctx.userId, undefined, {
      preventStartedReplacement: true,
      reuseExistingDate: true,
      forecast: { trigger: "generation", preserveCommittedToday: false },
    });
    return getTodayProgram(ctx.prisma, ctx.userId);
  }),

  replan: protectedProcedure.mutation(async ({ ctx }) => {
    await generateAndSaveProgram(ctx.prisma, ctx.userId, undefined, {
      preserveCompletedToday: true,
      forecast: {
        trigger: "explicit_replan",
        preserveCommittedToday: false,
      },
    });
    return getTodayProgram(ctx.prisma, ctx.userId);
  }),

  forecast: protectedProcedure.query(({ ctx }) =>
    getForecast(ctx.prisma, ctx.userId),
  ),

  revisions: protectedProcedure
    .input(programRevisionPageInputSchema.optional())
    .output(programRevisionPageSchema)
    .query(({ ctx, input }) =>
      getProgramRevisions(
        ctx.prisma,
        ctx.userId,
        programRevisionPageInputSchema.parse(input ?? {}),
      ),
    ),

  history: protectedProcedure
    .input(programHistoryInputSchema.optional())
    .output(programHistoryPageSchema)
    .query(({ ctx, input }) =>
      getProgramHistory(
        ctx.prisma,
        ctx.userId,
        programHistoryInputSchema.parse(input ?? {}),
      ),
    ),

  availability: protectedProcedure.query(({ ctx }) =>
    getWeeklyAvailability(ctx.prisma, ctx.userId),
  ),

  availabilityOverrides: protectedProcedure.query(({ ctx }) =>
    getAvailabilityOverrides(ctx.prisma, ctx.userId),
  ),

  saveAvailability: protectedProcedure
    .input(weeklyAvailabilityInputSchema)
    .mutation(async ({ ctx, input }) => {
      await saveWeeklyAvailability(ctx.prisma, ctx.userId, input);
      const started = await hasStartedToday(ctx.prisma, ctx.userId);
      return refreshForecast(
        ctx.prisma,
        ctx.userId,
        undefined,
        "availability",
        started,
      );
    }),

  saveAvailabilityOverride: protectedProcedure
    .input(availabilityOverrideInputSchema)
    .mutation(async ({ ctx, input }) => {
      await saveAvailabilityOverride(ctx.prisma, ctx.userId, input);
      const started = await hasStartedToday(ctx.prisma, ctx.userId);
      return refreshForecast(
        ctx.prisma,
        ctx.userId,
        undefined,
        "availability_override",
        started,
      );
    }),

  removeAvailabilityOverride: protectedProcedure
    .input(z.object({ date: z.number().int() }).strict())
    .mutation(async ({ ctx, input }) => {
      await removeAvailabilityOverride(ctx.prisma, ctx.userId, input.date);
      const started = await hasStartedToday(ctx.prisma, ctx.userId);
      return refreshForecast(
        ctx.prisma,
        ctx.userId,
        undefined,
        "availability_override_removed",
        started,
      );
    }),

  weeklyFocus: protectedProcedure.query(async ({ ctx }) => {
    const focus = await getWeeklyFocus(ctx.prisma, ctx.userId);
    if (!focus) return null;
    const cfg = loadMethodology(focus.methodologyVersion);
    const recommendation = recommendationForPersistedFocus(focus, cfg);
    return {
      ...focus,
      recommendation: {
        focusAreas: recommendation.focusAreas,
        supportingSignals: recommendation.supportingSignals,
        rationale: recommendation.rationale,
      },
      focusLabels: Object.fromEntries(
        cfg.dimensions.map((dimension) => [dimension.id, dimension.label]),
      ),
    };
  }),

  selectFocus: protectedProcedure
    .input(
      z.object({
        weeklyFocusId: z.string().min(1).max(80),
        focusAreas: z.array(z.string().min(1).max(80)).min(1).max(2),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const selected = await selectPersistedFocusChoice(
        ctx.prisma,
        ctx.userId,
        input.weeklyFocusId,
        input.focusAreas,
      );
      let forecastUpdated = true;
      try {
        const started = await hasStartedToday(ctx.prisma, ctx.userId);
        if (started) {
          const prepared = await prepareProgram(ctx.prisma, ctx.userId);
          await refreshForecast(
            ctx.prisma,
            ctx.userId,
            undefined,
            "focus_choice",
            true,
            prepared.forecastSource,
          );
        } else {
          await generateAndSaveProgram(ctx.prisma, ctx.userId, undefined, {
            preventStartedReplacement: true,
            forecast: {
              trigger: "focus_choice",
              preserveCommittedToday: false,
            },
          });
        }
      } catch {
        // The focus write is already durable. Report the partial outcome instead of
        // falsely telling the user that their choice was rejected.
        forecastUpdated = false;
      }
      return { focus: selected, forecastUpdated };
    }),

  // Null means the client should fall back to chess-engine judging.
  probeTablebase: publicProcedure
    .input(z.object({ fen: z.string().min(1) }))
    .query(({ ctx, input }) => {
      const userId = ctx.session?.user?.id;
      return lookupTablebase(ctx.prisma, userId ?? "guest", input.fen);
    }),

  bandExpectation: publicProcedure.query(async ({ ctx }) => {
    const cfg = loadMethodology();
    const userId = ctx.session?.user?.id;
    const rating = userId
      ? await resolveTacticalRating(ctx.prisma, userId, cfg)
      : 1450;
    const bandId = bandForRating(rating, cfg);
    return expectationForBand(bandId, cfg);
  }),
});
