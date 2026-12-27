// tRPC request context (BUILD.md §4: server/ is the typed API surface). Resolves
// the Auth.js session and hands the Prisma client to procedures. No business logic.

import { auth } from "@/server/auth";
import { prisma } from "@/db/client";

/** The address Vercel recorded for this request. Used in memory for rate limits only. */
function clientAddressFrom(headers: Headers): string | null {
  return (
    headers.get("x-real-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null
  );
}

export async function createTRPCContext(req: Request) {
  const session = await auth();
  return { session, prisma, clientAddress: clientAddressFrom(req.headers) };
}

export type TRPCContext = Omit<
  Awaited<ReturnType<typeof createTRPCContext>>,
  "clientAddress"
> & { clientAddress?: string | null };
