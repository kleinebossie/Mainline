// Server-side persistence for platform connections (BUILD.md §5.2). Wraps the pure
// `buildPlatformConnectionData` (which enforces the tokenless-Chess.com invariant)
// with the Prisma upsert. Used by the Auth.js events (Lichess link) and the
// connections tRPC router (public username links).

import type { Platform } from "@/integrations/adapter";
import {
  buildPlatformConnectionData,
  type ConnectionTokens,
  platformIsLoginProvider,
} from "@/integrations/connection";
import { prisma } from "@/db/client";

export async function upsertPlatformConnection(args: {
  userId: string;
  platform: Platform;
  externalUsername: string;
  tokens?: ConnectionTokens;
}) {
  const data = buildPlatformConnectionData(args);
  const preserveExistingTokens =
    args.tokens === undefined && platformIsLoginProvider(args.platform);
  const existing = await prisma.platformConnection.findUnique({
    where: {
      userId_platform: { userId: args.userId, platform: args.platform },
    },
    select: { externalUsername: true },
  });
  const accountChanged =
    existing !== null &&
    existing.externalUsername.toLowerCase() !==
      data.externalUsername.toLowerCase();
  return prisma.platformConnection.upsert({
    where: {
      userId_platform: { userId: args.userId, platform: args.platform },
    },
    create: { userId: args.userId, ...data },
    update: {
      externalUsername: data.externalUsername,
      ...(preserveExistingTokens
        ? {}
        : {
            accessToken: data.accessToken,
            refreshToken: data.refreshToken,
            scopes: data.scopes,
          }),
      status: data.status,
      // Another account has its own history, so the next sync starts from the beginning.
      ...(accountChanged ? { lastSyncedAt: null } : {}),
    },
  });
}

export function replacesOAuthUsername(
  existing: { externalUsername: string; accessToken: string | null } | null,
  nextUsername: string,
): boolean {
  return Boolean(
    existing?.accessToken &&
    existing.externalUsername.toLowerCase() !== nextUsername.toLowerCase(),
  );
}
