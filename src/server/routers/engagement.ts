import { z } from "zod";

import { markRewardEventsSeen } from "@/db/engagement";
import { protectedProcedure, router } from "@/server/trpc";

export const engagementRouter = router({
  markSeen: protectedProcedure
    .input(z.object({ ids: z.array(z.string().min(1)).max(50) }))
    .mutation(({ ctx, input }) =>
      markRewardEventsSeen(ctx.prisma, ctx.userId, input.ids),
    ),
});
