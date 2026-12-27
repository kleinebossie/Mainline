// Game import: on demand from a linked account, or from pasted PGN.

import { randomUUID } from "node:crypto";

import { parseManualPgnBatch } from "@/integrations/manual-pgn";
import { runImportForUser } from "@/server/import";
import {
  ApiCallBudgetExceededError,
  API_BUDGET_WINDOW_MS,
  apiBudgetWindowStart,
  assertApiCallBudget,
} from "@/server/api-budget";
import { systemClock } from "@/lib/clock";
import {
  manualPgnImportInputSchema,
  manualPgnTextSchema,
} from "@/lib/manual-import";
import {
  importManualPgnBatchWithinQuota,
  ManualGameQuotaExceededError,
  ManualImportContentionError,
  previewManualPgn,
} from "@/server/manual-import";
import { captureOperationalEvent } from "@/server/observability";
import { expectedError } from "@/server/errors";
import { assertGuestAllowance } from "@/server/guest-rate-limit";
import { protectedProcedure, publicProcedure, router } from "@/server/trpc";

export function manualImportJobKey(userId: string, now: Date): string {
  const windowStart = apiBudgetWindowStart(now, API_BUDGET_WINDOW_MS);
  return `manual:${userId}:${windowStart.toISOString()}`;
}

async function assertManualImportRequestBudget(
  db: Parameters<typeof assertApiCallBudget>[0],
  userId: string,
): Promise<void> {
  try {
    await assertApiCallBudget(
      db,
      userId,
      "manual",
      new Date(systemClock.now()),
    );
  } catch (error) {
    if (error instanceof ApiCallBudgetExceededError) {
      throw expectedError.tooManyRequests(
        "PGN checks and imports are limited each hour. Wait a bit and try again.",
        error,
      );
    }
    throw error;
  }
}

export const importRouter = router({
  // Coalesce manual retries inside the external API budget window. Failed jobs reuse
  // the same ledger row, while the next window permits a fresh sync.
  sync: protectedProcedure.mutation(async ({ ctx }) => {
    const summary = await runImportForUser(
      ctx.prisma,
      ctx.userId,
      manualImportJobKey(ctx.userId, new Date(systemClock.now())),
    );
    return summary;
  }),

  manualPreview: publicProcedure
    .input(manualPgnTextSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session?.user?.id;
      if (userId) {
        await assertManualImportRequestBudget(ctx.prisma, userId);
      } else {
        assertGuestAllowance(ctx, "compute");
      }
      return previewManualPgn(input);
    }),

  manualCreate: publicProcedure
    .input(manualPgnImportInputSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session?.user?.id;
      if (!userId) {
        assertGuestAllowance(ctx, "compute");
        const preview = parseManualPgnBatch(input.pgnText);
        if (!preview.ok) {
          return { ok: false as const, message: preview.message };
        }
        // A guest stores the games in the browser, so each one needs its own PGN.
        const canonical = new Map(
          preview.entries.flatMap((entry) =>
            entry.status === "valid"
              ? [[entry.index, entry.canonicalPgn] as const]
              : [],
          ),
        );
        return {
          ok: true as const,
          totalBytes: preview.totalBytes,
          imported: input.games.length,
          duplicates: 0,
          entries: input.games.flatMap((game) => {
            const parsed = canonical.get(game.index);
            return parsed
              ? [
                  {
                    status: "imported" as const,
                    index: game.index,
                    gameId: `guest_manual_${randomUUID()}`,
                    pgn: parsed,
                  },
                ]
              : [];
          }),
        };
      }
      await assertManualImportRequestBudget(ctx.prisma, userId);
      let result;
      try {
        result = await importManualPgnBatchWithinQuota(
          ctx.prisma,
          userId,
          input.pgnText,
          input.games,
        );
      } catch (error) {
        if (error instanceof ManualGameQuotaExceededError) {
          throw expectedError.tooManyRequests(
            `You can store up to ${error.limit} PGN games. Import a smaller batch if you have room.`,
            error,
          );
        }
        if (error instanceof ManualImportContentionError) {
          throw expectedError.tooManyRequests(
            "Another PGN import is still running. Wait a moment and try again.",
            error,
          );
        }
        throw error;
      }
      captureOperationalEvent({
        operation: "import",
        status: result.ok ? "success" : "blocked",
        count: result.imported,
      });
      return result;
    }),
});
