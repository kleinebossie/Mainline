// Training without an account. Both calls only read, but they are mutations because the
// browser's history is too long for a query string.

import {
  guestBlockInputSchema,
  guestPlanInputSchema,
} from "@/lib/guest-training";
import { loadMethodology, type MethodologyConfig } from "@/methodology";
import {
  describeReview,
  guestReviewInputSchema,
  guestReviewQueueInputSchema,
  planReviewQueue,
} from "@/server/game-review";
import { assertGuestAllowance } from "@/server/guest-rate-limit";
import { buildGuestBlock, buildGuestPlan } from "@/server/guest-training";
import { publicProcedure, router } from "@/server/trpc";

const guestProcedure = publicProcedure.use(({ ctx, next }) => {
  assertGuestAllowance(ctx, "compute");
  return next();
});

const defaultRating = (cfg: MethodologyConfig) =>
  cfg.assessment.calibration.startRating.value;

export const guestRouter = router({
  plan: guestProcedure
    .input(guestPlanInputSchema)
    .mutation(({ ctx, input }) => buildGuestPlan(ctx.prisma, input)),

  block: guestProcedure
    .input(guestBlockInputSchema)
    .mutation(({ ctx, input }) => buildGuestBlock(ctx.prisma, input)),

  reviewQueue: guestProcedure
    .input(guestReviewQueueInputSchema)
    .mutation(({ input }) => {
      const cfg = loadMethodology();
      return planReviewQueue(
        {
          ...input,
          playingRating: input.playingRating ?? defaultRating(cfg),
          now: Date.now(),
        },
        cfg,
      );
    }),

  review: guestProcedure.input(guestReviewInputSchema).mutation(({ input }) => {
    const cfg = loadMethodology();
    return describeReview(
      input,
      input.playingRating ?? defaultRating(cfg),
      Date.now(),
      cfg,
    );
  }),
});
