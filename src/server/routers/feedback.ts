import {
  productFeedbackInputSchema,
  trainingFeedbackInputSchema,
} from "@/lib/feedback";
import {
  claimTrainingFeedbackPrompt,
  submitProductFeedback,
  submitTrainingFeedback,
} from "@/server/feedback";
import { protectedProcedure, router } from "@/server/trpc";

export const feedbackRouter = router({
  claimPrompt: protectedProcedure.mutation(({ ctx }) =>
    claimTrainingFeedbackPrompt(ctx.prisma, ctx.userId),
  ),
  submitTraining: protectedProcedure
    .input(trainingFeedbackInputSchema)
    .mutation(({ ctx, input }) =>
      submitTrainingFeedback(ctx.prisma, ctx.userId, input),
    ),
  submitProduct: protectedProcedure
    .input(productFeedbackInputSchema)
    .mutation(({ ctx, input }) =>
      submitProductFeedback(ctx.prisma, ctx.userId, input),
    ),
});
