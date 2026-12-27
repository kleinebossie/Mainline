// Limits what one anonymous visitor can make this server do. Signed-in users have a
// database budget; a guest has no account to charge, so this counts per address in memory.
// Each server instance counts alone, which is enough to stop a loop from one machine.

import { expectedError } from "@/server/errors";
import type { TRPCContext } from "@/server/context";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_TRACKED_ADDRESSES = 5_000;

/** Calls per window. Platform calls spend the shared Lichess and Chess.com allowance. */
const LIMITS = { platform: 40, compute: 200 } as const;
export type GuestCallKind = keyof typeof LIMITS;

const buckets = new Map<string, { count: number; resetAt: number }>();

export function consumeGuestCall(
  address: string,
  kind: GuestCallKind,
  now: number,
): boolean {
  const key = `${kind}:${address}`;
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_TRACKED_ADDRESSES) {
      for (const [entry, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(entry);
      }
      // Still full of live entries: forget the oldest one.
      if (buckets.size >= MAX_TRACKED_ADDRESSES) {
        buckets.delete(buckets.keys().next().value!);
      }
    }
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= LIMITS[kind];
}

export function assertGuestAllowance(
  ctx: Pick<TRPCContext, "clientAddress">,
  kind: GuestCallKind,
): void {
  if (!ctx.clientAddress) return;
  if (!consumeGuestCall(ctx.clientAddress, kind, Date.now())) {
    throw expectedError.tooManyRequests(
      "Too many requests from this network. Wait a few minutes, then try again.",
    );
  }
}
