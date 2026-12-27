// Library API (BUILD.md M14 · §4.2–4.4). `get` returns the band-appropriate book
// recommendations, the book-study protocol, and the 2D/3D modality + OTB guidance (gated by
// the user's play medium); `logSession` records an external book-study session — feeding the
// SAME adaptation loop as every in-app outcome (logOutcome) and returning the 85%-rule nudge.
// All graded logic is in the pure provider + library assembler; this router only orchestrates (L1).

import { z } from "zod";

import { logOutcome } from "@/server/tracker";
import { resolveLibraryRating } from "@/server/profile";
import { getCurrentConstraints } from "@/server/constraints";
import { ownedRefs, TARGET_FOCUSES } from "@/lib/constraints";
import {
  bandForRating,
  bookDifficultyFeedback,
  loadMethodology,
  rationaleFor,
} from "@/methodology";
import { bookPositionSchema } from "@/lib/tracker";
import { publicProcedure, router } from "@/server/trpc";
import { buildLibrary, getLibrary } from "@/server/library";

export const libraryRouter = router({
  get: publicProcedure
    .input(
      z
        .object({
          /** What the browser of a visitor knows. Ignored for accounts. */
          guest: z.object({
            rating: z.number().finite().min(0).max(5000).nullable(),
            targetFocus: z.enum(TARGET_FOCUSES),
            ownedRefs: z.array(z.string().min(1).max(200)).max(200),
          }),
        })
        .partial()
        .default({}),
    )
    .query(async ({ ctx, input }) => {
      const cfg = loadMethodology();
      const userId = ctx.session?.user?.id;
      if (!userId) {
        const { rating, targetFocus, ownedRefs } = input.guest ?? {
          rating: null,
          targetFocus: "online",
          ownedRefs: [],
        };
        const band = bandForRating(
          rating ?? cfg.assessment.calibration.startRating.value,
          cfg,
        );
        return buildLibrary(
          { band, targetFocus, ownedRefs, progress: [] },
          cfg,
        );
      }
      const [rating, constraints] = await Promise.all([
        resolveLibraryRating(ctx.prisma, userId, cfg),
        getCurrentConstraints(ctx.prisma, userId),
      ]);
      return getLibrary(
        ctx.prisma,
        userId,
        rating,
        constraints?.formatPrefs.targetFocus ?? "online",
        constraints ? ownedRefs(constraints) : [],
      );
    }),

  // Log one external book-study session. The self-reported success rate is used ONLY for the
  // 85% difficulty nudge: never skill (Seam 2). Outcomes feed the unchanged adaptation loop.
  logSession: publicProcedure
    .input(
      z.object({
        requestId: z.string().uuid(),
        programItemId: z.string().min(1).optional(),
        resourceRefId: z.string().min(1).max(200),
        durationMin: z.number().nonnegative().max(600).optional(),
        position: bookPositionSchema.extend({
          unitCount: z.number().int().positive().max(10_000),
        }),
        successRate: z.number().min(0).max(1).optional(),
        woodpeckerCycle: z.number().int().min(1).max(99).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session?.user?.id;
      const cfg = loadMethodology();
      const feedback =
        input.successRate != null
          ? bookDifficultyFeedback({ successRate: input.successRate }, cfg)
          : null;
      const copy = rationaleFor(cfg.bookStudy.calibrationRationaleKey, cfg);
      const citationSource =
        cfg.evidenceLedger.find((entry) => entry.key === copy.citationKey)
          ?.source ?? null;
      const feedbackCopy = feedback
        ? {
            text: copy.value,
            grade: copy.grade,
            tier: copy.tier,
            citationKey: copy.citationKey,
            citationSource,
            soften: copy.soften,
            flag: copy.flag,
          }
        : null;

      if (!userId) {
        return {
          scheduledReviews: 0,
          rewardEvents: [],
          feedback,
          feedbackCopy,
        };
      }

      const selfReport =
        input.successRate != null || input.woodpeckerCycle != null
          ? {
              successRate: input.successRate,
              woodpeckerCycle: input.woodpeckerCycle,
            }
          : undefined;
      const result = await logOutcome(ctx.prisma, userId, {
        requestId: input.requestId,
        programItemId: input.programItemId,
        type: "book_session",
        resourceRefId: input.resourceRefId,
        durationMin: input.durationMin,
        position: input.position,
        selfReport,
      });

      return {
        ...result,
        feedback,
        feedbackCopy,
      };
    }),
});
