// Connection management API (BUILD.md M1). Lists a user's platform connections,
// links Lichess or Chess.com by username after public profile validation, and
// disconnects/revokes a connection. Lichess OAuth remains a sign-in provider and
// its Auth.js event can still create a token-backed connection.

import { z } from "zod";
import type { Prisma } from "@prisma/client";

import { PlatformError, type Platform } from "@/integrations/adapter";
import { chessComAdapter } from "@/integrations/chesscom/adapter";
import {
  lichessAdapter,
  revokeLichessToken,
} from "@/integrations/lichess/adapter";
import {
  ApiCallBudgetExceededError,
  assertApiCallBudget,
} from "@/server/api-budget";
import {
  replacesOAuthUsername,
  upsertPlatformConnection,
} from "@/server/connections";
import { expectedError } from "@/server/errors";
import { assertGuestAllowance } from "@/server/guest-rate-limit";
import { protectedProcedure, publicProcedure, router } from "@/server/trpc";
import { lockUserProgramMutation } from "@/db/user-mutation-lock";

const ADAPTERS = { lichess: lichessAdapter, chesscom: chessComAdapter };

function profileLookupError(
  error: unknown,
  platform: Platform,
  username: string,
) {
  const label = platform === "lichess" ? "Lichess" : "Chess.com";
  if (error instanceof PlatformError && error.code === "not_found") {
    return expectedError.badRequest(
      `No ${label} player named "${username}" was found. Check the spelling and try again.`,
      error,
    );
  }
  if (
    error instanceof ApiCallBudgetExceededError ||
    (error instanceof PlatformError && error.code === "rate_limited")
  ) {
    return expectedError.tooManyRequests(
      `${label} is limiting requests right now. Wait a moment and try again.`,
      error,
    );
  }
  if (error instanceof PlatformError) {
    return expectedError.upstreamUnavailable(
      `${label} did not respond. Your account was not connected. Try again in a moment.`,
      error,
    );
  }
  throw error;
}

export const connectionsRouter = router({
  // Tokens are NEVER selected — the client only sees safe metadata.
  list: protectedProcedure.query(async ({ ctx }) => {
    const user = await ctx.prisma.user.findUnique({
      where: { id: ctx.userId },
      select: { primaryPlatform: true },
    });
    const connections = await ctx.prisma.platformConnection.findMany({
      where: { userId: ctx.userId },
      orderBy: { connectedAt: "asc" },
      select: {
        id: true,
        platform: true,
        externalUsername: true,
        status: true,
        connectedAt: true,
        lastSyncedAt: true,
      },
    });
    return connections.map((connection) => ({
      ...connection,
      isPrimary: connection.platform === user?.primaryPlatform,
    }));
  }),

  /** The account that sets the playing rating and the "play a game" link. */
  setPrimary: protectedProcedure
    .input(z.object({ platform: z.enum(["lichess", "chesscom"]) }))
    .mutation(async ({ ctx, input }) => {
      await ctx.prisma.user.update({
        where: { id: ctx.userId },
        data: { primaryPlatform: input.platform },
      });
    }),

  /** Look the player up, then link them. A visitor's browser stores the result itself. */
  add: publicProcedure
    .input(
      z.object({
        platform: z.enum(["lichess", "chesscom"]),
        username: z.string().trim().min(1).max(50),
      }),
    )
    .mutation(async ({ ctx, input: { platform, username } }) => {
      const userId = ctx.session?.user?.id;
      const profile = await ADAPTERS[platform]
        .fetchProfile({
          platform,
          externalUsername: username,
          beforeRequest: async () => {
            if (userId) {
              await assertApiCallBudget(
                ctx.prisma,
                userId,
                platform,
                new Date(),
              );
            } else {
              assertGuestAllowance(ctx, "platform");
            }
          },
        })
        .catch((error: unknown) => {
          throw profileLookupError(error, platform, username);
        });
      const { externalUsername, ratings } = profile;

      if (!userId) {
        return { id: `guest_${platform}`, platform, externalUsername, ratings };
      }

      if (platform === "lichess") {
        const existing = await ctx.prisma.platformConnection.findUnique({
          where: { userId_platform: { userId, platform } },
          select: { externalUsername: true, accessToken: true },
        });
        if (replacesOAuthUsername(existing, externalUsername)) {
          throw expectedError.conflict(
            "Disconnect your signed-in Lichess account before connecting a different username.",
          );
        }
      }
      const connection = await upsertPlatformConnection({
        userId,
        platform,
        externalUsername,
      });
      await ctx.prisma.user.updateMany({
        where: { id: userId, primaryPlatform: null },
        data: { primaryPlatform: platform },
      });
      if (Object.keys(ratings).length > 0) {
        await ctx.prisma.chessProfileSnapshot.create({
          data: {
            userId,
            platform,
            capturedAt: new Date(),
            ratings: ratings as unknown as Prisma.InputJsonValue,
            totalGames: profile.totalGames ?? 0,
            raw: {},
          },
        });
      }
      return { id: connection.id, platform, externalUsername, ratings };
    }),

  disconnect: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const { userId } = ctx;
      const conn = await ctx.prisma.platformConnection.findFirst({
        where: { id: input.id, userId },
      });
      if (!conn) {
        throw expectedError.notFound(
          "That account is no longer connected. Reload to see your current list.",
        );
      }
      // Best-effort token revocation so we stop holding a live Lichess credential.
      if (conn.platform === "lichess" && conn.accessToken) {
        await revokeLichessToken(conn.accessToken, () =>
          assertApiCallBudget(ctx.prisma, userId, "lichess", new Date()),
        ).catch(() => {
          /* local disconnect proceeds regardless (§6.2) */
        });
      }
      await ctx.prisma.$transaction(async (tx) => {
        await lockUserProgramMutation(tx, userId);
        // Import jobs are not relational rows, so erase their correlatable
        // connection id before the connection itself becomes undiscoverable.
        await tx.jobRun.deleteMany({
          where: { key: { endsWith: `:${conn.id}` } },
        });
        await tx.platformConnection.deleteMany({
          where: { id: conn.id, userId },
        });
      });
      return { id: conn.id };
    }),
});
