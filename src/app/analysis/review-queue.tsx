"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ManualGameImport } from "@/app/analysis/manual-game-import";
import { useGuestGames } from "@/app/analysis/use-games";
import { FocusShell } from "@/components/focus-shell";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { StatusMessage } from "@/components/ui/status-message";
import { useViewer } from "@/components/viewer";
import { readGuestGamesCache } from "@/lib/guest-games";
import {
  getGuestSession,
  guestLinkedRating,
  reviewedGuestGameIds,
  updateGuestProgramItemStatus,
} from "@/lib/guest-session";
import { trpc, type RouterOutputs } from "@/lib/trpc/react";

type Queue = RouterOutputs["analysis"]["queue"];

/** Today's review block, for an account or for this browser. */
function useQueue(itemId: string) {
  const { isGuest } = useViewer();
  const utils = trpc.useUtils();
  const { fetchGames } = useGuestGames();
  const { mutateAsync: sync } = trpc.import.sync.useMutation();
  const { mutateAsync: planForGuest } = trpc.guest.reviewQueue.useMutation();
  const { mutateAsync: complete } =
    trpc.tracker.completeProgramItem.useMutation();

  const plan = useCallback(async (): Promise<Queue> => {
    if (!isGuest) {
      return utils.analysis.queue.fetch(
        { programItemId: itemId },
        { staleTime: 0 },
      );
    }
    const session = getGuestSession();
    const { program, activityEvents } = session;
    const item = program?.items.find(({ id }) => id === itemId);
    if (!program || !item) {
      throw new Error("The block is not part of today's plan.");
    }
    const reviewed = reviewedGuestGameIds(activityEvents);
    const { budgetMinutes } = item.params as { budgetMinutes?: unknown };
    return planForGuest({
      budgetMinutes:
        typeof budgetMinutes === "number" ? budgetMinutes : item.estMinutes,
      reviews: activityEvents
        .filter(
          (event) =>
            event.type === "game_analysed" &&
            event.occurredAt.slice(0, 10) ===
              program.scheduledDate.slice(0, 10),
        )
        .map(({ payload: { durationSeconds } }) => ({
          durationSeconds:
            typeof durationSeconds === "number" ? durationSeconds : null,
        })),
      candidates: readGuestGamesCache()
        .filter((game) => !reviewed.has(game.id))
        .map((game) => ({
          id: game.id,
          playedAtMs: game.playedAt ? Date.parse(game.playedAt) : null,
          result: game.result,
          scanned: game.rawFeatures != null,
        })),
      playingRating:
        guestLinkedRating(session) ??
        session.baseline?.tacticalRatingEstimate ??
        null,
      closed: item.status !== "pending",
    });
  }, [isGuest, itemId, planForGuest, utils]);

  /** Looks for new games once before it reports that there are none. */
  const load = useCallback(async (): Promise<Queue> => {
    const first = await plan();
    if (first.finished || first.nextGameId) return first;
    if (isGuest) await fetchGames();
    else await sync();
    return plan();
  }, [fetchGames, isGuest, plan, sync]);

  const close = useCallback(async () => {
    if (isGuest) {
      updateGuestProgramItemStatus(itemId, "done");
      return;
    }
    await complete({ requestId: crypto.randomUUID(), programItemId: itemId });
    await utils.program.getToday.invalidate();
  }, [complete, isGuest, itemId, utils]);

  return { load, close };
}

/** The stop between two games of a review block. With a game left, it opens that game. */
export function ReviewQueue({ itemId }: { itemId: string }) {
  const router = useRouter();
  const { load, close } = useQueue(itemId);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [importing, setImporting] = useState(false);
  const busy = useRef(false);

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setQueue(null);
    try {
      const next = await load();
      if (!next.finished && next.nextGameId && next.completed === 0) {
        router.replace(reviewUrl(next.nextGameId, itemId));
        return;
      }
      if (next.finished && !next.closed) await close();
      setQueue(next);
    } catch (cause) {
      setError(cause ?? new Error("The block did not load."));
    } finally {
      busy.current = false;
    }
  }, [close, itemId, load, router]);
  useEffect(() => void start(), [start]);

  const next = queue && !queue.finished ? queue.nextGameId : null;
  return (
    <FocusShell title="Game review">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-8">
        {error != null ? (
          <ErrorNotice
            error={error}
            heading="This block did not open"
            message="It may belong to an earlier plan. Try again, or go back to Today."
            onRetry={() => void start()}
          />
        ) : !queue ? (
          <StatusMessage tone="loading">Choosing your next game…</StatusMessage>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <h1 className="font-serif text-3xl font-semibold text-ink">
                {queue.finished
                  ? "Block done"
                  : next
                    ? `${queue.completed} of ${queue.targetCount} games reviewed`
                    : queue.completed > 0
                      ? "No other games to review"
                      : "No games to review yet"}
              </h1>
              {!queue.finished && !next && (
                <p className="leading-relaxed text-graphite">
                  Play a game, connect your chess account, or add a PGN.
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              {next && (
                <Link
                  href={reviewUrl(next, itemId)}
                  className={buttonVariants({ size: "lg" })}
                >
                  Next game
                </Link>
              )}
              {!queue.finished && !next && (
                <>
                  <Link
                    href="/settings#accounts"
                    className={buttonVariants({ size: "lg" })}
                  >
                    Connect an account
                  </Link>
                  <Button variant="outline" onClick={() => setImporting(true)}>
                    Add a PGN
                  </Button>
                </>
              )}
              <Link
                href="/today"
                className={buttonVariants(
                  queue.finished ? { size: "lg" } : { variant: "quiet" },
                )}
              >
                Back to Today
              </Link>
            </div>
          </>
        )}
      </div>
      <ManualGameImport
        open={importing}
        onOpenChange={setImporting}
        onImported={() => void start()}
      />
    </FocusShell>
  );
}

const reviewUrl = (gameId: string, itemId: string) =>
  `/analysis/${encodeURIComponent(gameId)}?item=${encodeURIComponent(itemId)}`;
