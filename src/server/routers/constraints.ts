// The current time budget, formats, and goals. Visitors keep theirs in the browser.

import { constraintsInputSchema } from "@/lib/constraints";
import { getCurrentConstraints, saveConstraints } from "@/server/constraints";
import { protectedProcedure, router } from "@/server/trpc";

export const constraintsRouter = router({
  getCurrent: protectedProcedure.query(({ ctx }) =>
    getCurrentConstraints(ctx.prisma, ctx.userId),
  ),

  save: protectedProcedure
    .input(constraintsInputSchema)
    .mutation(({ ctx, input }) =>
      saveConstraints(ctx.prisma, ctx.userId, input),
    ),
});
