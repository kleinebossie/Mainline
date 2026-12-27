import { z } from "zod";

import {
  applyCalibrationResponse,
  applyGuestCalibrationResponse,
  getCalibrationState,
  getGuestCalibrationState,
  guestCalibrationSchema,
} from "@/server/assessment";
import { publicProcedure, router } from "@/server/trpc";

const emptyGuest = { responses: [], startRating: null };

export const assessmentRouter = router({
  state: publicProcedure
    .input(z.object({ guest: guestCalibrationSchema.optional() }).optional())
    .query(({ ctx, input }) => {
      const userId = ctx.session?.user?.id;
      return userId
        ? getCalibrationState(ctx.prisma, userId)
        : getGuestCalibrationState(ctx.prisma, input?.guest ?? emptyGuest);
    }),

  submit: publicProcedure
    .input(
      z.object({
        ratingShown: z.number().int(),
        correct: z.boolean(),
        puzzleId: z.string().max(40).optional(),
        guest: guestCalibrationSchema.optional(),
      }),
    )
    .mutation(async ({ ctx, input: { guest, ...answer } }) => {
      const userId = ctx.session?.user?.id;
      if (!userId) {
        return applyGuestCalibrationResponse(
          ctx.prisma,
          guest ?? emptyGuest,
          answer,
        );
      }
      return {
        ...(await applyCalibrationResponse(
          ctx.prisma,
          userId,
          answer,
          new Date(),
        )),
        guestResponses: null,
      };
    }),
});
