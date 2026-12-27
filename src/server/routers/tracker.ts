// Tracker API (BUILD.md M7 · §7.3, §7.4). `logOutcome` appends one immutable outcome and
// runs the adaptation loop (the loop closes); `dueReviews` reports how many spaced reviews
// are due now (for a UI nudge). All graded logic is in the pure adaptation core + provider;
// this router only orchestrates (L1).

import { completeProgramItem, logOutcome, undoSkip } from "@/server/tracker";
import { countDueScheduleStates } from "@/db/tracker";
import { publicProcedure, router } from "@/server/trpc";
import {
  completeProgramItemInputSchema,
  logOutcomeInputSchema,
} from "@/lib/tracker";

export const trackerRouter = router({
  logOutcome: publicProcedure
    .input(logOutcomeInputSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session?.user?.id;
      if (!userId) {
        return {
          scheduledReviews: 0,
          rewardEvents: [],
        };
      }
      return logOutcome(ctx.prisma, userId, input);
    }),

  completeProgramItem: publicProcedure
    .input(completeProgramItemInputSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session?.user?.id;
      if (!userId) {
        return { ok: true as const };
      }
      return completeProgramItem(ctx.prisma, userId, input);
    }),

  undoSkip: publicProcedure
    .input(logOutcomeInputSchema.pick({ programItemId: true }).required())
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session?.user?.id;
      if (!userId) {
        return { ok: true as const };
      }
      return undoSkip(ctx.prisma, userId, input.programItemId);
    }),

  dueReviews: publicProcedure.query(({ ctx }) => {
    const userId = ctx.session?.user?.id;
    if (!userId) return 0;
    return countDueScheduleStates(ctx.prisma, userId, new Date());
  }),
});
