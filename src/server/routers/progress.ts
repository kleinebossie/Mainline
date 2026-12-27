import { getProgressSummary } from "@/server/progress";
import { protectedProcedure, router } from "@/server/trpc";

export const progressRouter = router({
  summary: protectedProcedure.query(({ ctx }) =>
    getProgressSummary(ctx.prisma, ctx.userId),
  ),
});
