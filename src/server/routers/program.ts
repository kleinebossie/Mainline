// Program transport only. Graded logic remains in Engine and methodology functions.

import { z } from "zod";

import {
  generateAndSaveProgram,
  getTodayProgram,
  paramsOf,
  toTodayItem,
} from "@/server/program";
import { resolveTacticalRating } from "@/server/profile";
import { protectedProcedure, publicProcedure, router } from "@/server/trpc";
import { loadMethodology, bandForRating } from "@/methodology";
import {
  inRefOrder,
  toPuzzleSolvable,
  trainerPolicy,
  type Solvable,
} from "@/server/board-trainer";
import { selectBlockPuzzles } from "@/server/puzzle-block";
import { findPracticeItemsByIds } from "@/db/practice";
import { getTargetFocus } from "@/server/constraints";
import {
  programHistoryInputSchema,
  programHistoryPageSchema,
} from "@/lib/program-history";
import { getProgramHistory } from "@/server/program-history";
import { expectedError } from "@/server/errors";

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
        const items = await findPracticeItemsByIds(ctx.prisma, userId, refs);
        solvables = inRefOrder(items, refs, (item) => item.id).map((pi) => ({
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
        const items = await findPracticeItemsByIds(ctx.prisma, userId, refs);
        solvables = inRefOrder(items, refs, (item) => item.id).map((pi) => {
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
          solvables = inRefOrder(puzzles, dueIds, (p) => p.puzzleId).map(
            toPuzzleSolvable,
          );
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
            OR: [{ programItemId: null }, { programItemId: { not: item.id } }],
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
      return {
        item: todayItem,
        solvables,
        /** Positions of this block that already have a saved result. */
        attemptedCount: total - solvables.length,
        ...trainerPolicy({ band, targetFocus }, cfg),
        nextItem,
      };
    }),

  generate: protectedProcedure.mutation(async ({ ctx }) => {
    await generateAndSaveProgram(ctx.prisma, ctx.userId, undefined, {
      preventStartedReplacement: true,
      reuseExistingDate: true,
    });
    return getTodayProgram(ctx.prisma, ctx.userId);
  }),

  replan: protectedProcedure.mutation(async ({ ctx }) => {
    await generateAndSaveProgram(ctx.prisma, ctx.userId, undefined, {
      preserveCompletedToday: true,
    });
    return getTodayProgram(ctx.prisma, ctx.userId);
  }),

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
});
