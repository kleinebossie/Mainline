import { z } from "zod";

export const trainingFeedbackScopeSchema = z.enum(["program", "item"]);
export const trainingFeedbackSourceSchema = z.enum([
  "weekly_check_in",
  "always_available",
  "contextual",
]);
export const trainingFeedbackRelevanceSchema = z.enum([
  "relevant",
  "neutral",
  "not_relevant",
]);
export const trainingFeedbackEnjoymentSchema = z.enum([
  "enjoyed",
  "neutral",
  "not_enjoyed",
]);
export const trainingFeedbackTimeFitSchema = z.enum([
  "too_short",
  "fits",
  "too_long",
]);

export const trainingFeedbackInputSchema = z
  .object({
    requestId: z.string().min(1).max(120),
    scope: trainingFeedbackScopeSchema,
    source: trainingFeedbackSourceSchema,
    programId: z.string().min(1).max(120).optional(),
    programItemId: z.string().min(1).max(120).optional(),
    relevance: trainingFeedbackRelevanceSchema,
    enjoyment: trainingFeedbackEnjoymentSchema,
    timeFit: trainingFeedbackTimeFitSchema,
    frictionTags: z.array(z.string().min(1).max(80)).max(6).default([]),
    comment: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.scope === "item" && !value.programItemId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["programItemId"],
        message: "Item feedback requires a training block.",
      });
    }
    if (value.scope === "program" && !value.programId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["programId"],
        message: "Program feedback requires a program.",
      });
    }
    if (value.scope === "program" && value.programItemId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["programItemId"],
        message: "Program feedback cannot target one training block.",
      });
    }
  });
export type TrainingFeedbackInput = z.infer<typeof trainingFeedbackInputSchema>;

export const productFeedbackInputSchema = z
  .object({
    requestId: z.string().min(1).max(120),
    category: z.enum(["bug", "confusing", "idea", "other"]),
    message: z.string().trim().min(1).max(2000),
    contactAllowed: z.boolean(),
  })
  .strict();
export type ProductFeedbackInput = z.infer<typeof productFeedbackInputSchema>;
