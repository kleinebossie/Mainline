"use client";

// One block, two places it can live: the database for accounts, this browser for guests.
// The trainers below only see a TrainingSource and never need to know which.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  getGuestSession,
  guestAttempts,
  recordGuestAttempt,
  updateGuestProgramItemStatus,
} from "@/lib/guest-session";
import type { GuestBlockInput } from "@/lib/guest-training";
import {
  createResultQueue,
  type ResultQueue,
  type ResultQueueState,
} from "@/lib/result-queue";
import { trpc, type RouterOutputs } from "@/lib/trpc/react";

type AccountBlock = NonNullable<RouterOutputs["program"]["getTrainItem"]>;

export type TrainingBlock = Pick<
  AccountBlock,
  "solvables" | "attemptedCount" | "affordances" | "redoFlow"
> & {
  item: Pick<
    AccountBlock["item"],
    | "label"
    | "activityType"
    | "estMinutes"
    | "rationaleText"
    | "evidenceGrade"
    | "evidenceTier"
    | "citationKey"
    | "citationSource"
    | "confidence"
    | "soften"
    | "status"
  >;
  nextItem: Pick<
    NonNullable<AccountBlock["nextItem"]>,
    "label" | "url" | "delivery" | "estMinutes"
  > | null;
};
export type TrainingPosition = TrainingBlock["solvables"][number];

export interface TrainingSource {
  block: TrainingBlock | null;
  loading: boolean;
  error: unknown;
  reload: () => void;
  saving: ResultQueueState;
  retrySave: () => void;
  record: (
    position: TrainingPosition,
    result: { correct: boolean; solveTimeMs: number },
  ) => void;
  close: (status: "done" | "skipped") => void;
}

const SAVED: ResultQueueState = { pending: 0, error: null };

export function useAccountBlock(
  programItemId: string,
  enabled: boolean,
): TrainingSource {
  const utils = trpc.useUtils();
  // A refetch in the middle of a block would swap the positions under the player.
  const query = trpc.program.getTrainItem.useQuery(
    { programItemId },
    {
      enabled,
      retry: false,
      gcTime: 0,
      staleTime: Infinity,
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    },
  );

  const [saving, setSaving] = useState(SAVED);
  const queueRef = useRef<ResultQueue<() => Promise<unknown>> | null>(null);
  const push = useCallback((job: () => Promise<unknown>) => {
    queueRef.current ??= createResultQueue((send) => send(), setSaving);
    queueRef.current.push(job);
  }, []);

  const record = useCallback<TrainingSource["record"]>(
    (position, { correct, solveTimeMs }) => {
      const input = {
        requestId: crypto.randomUUID(),
        programItemId,
        completeProgramItem: false,
        correct,
        solveTimeMs: Math.round(solveTimeMs),
        ...(position.kind === "puzzle"
          ? { type: "puzzle_attempt" as const, puzzleId: position.id }
          : { type: "drill_done" as const, practiceItemId: position.id }),
      };
      push(() => utils.client.tracker.logOutcome.mutate(input));
    },
    [programItemId, push, utils],
  );

  const close = useCallback<TrainingSource["close"]>(
    (status) => {
      const requestId = crypto.randomUUID();
      push(async () => {
        if (status === "done") {
          await utils.client.tracker.completeProgramItem.mutate({
            requestId,
            programItemId,
          });
        } else {
          await utils.client.tracker.logOutcome.mutate({
            requestId,
            programItemId,
            type: "skip",
          });
        }
        utils.program.getToday.setData(undefined, (current) =>
          current
            ? {
                ...current,
                items: current.items.map((item) =>
                  item.id === programItemId ? { ...item, status } : item,
                ),
              }
            : current,
        );
        void utils.program.getToday.invalidate();
        void utils.program.history.invalidate();
        void utils.tracker.dueReviews.invalidate();
      });
    },
    [programItemId, push, utils],
  );

  return {
    block: query.data ?? null,
    loading: query.isFetching,
    error: query.error,
    reload: () => void query.refetch(),
    saving,
    retrySave: () => queueRef.current?.retry(),
    record,
    close,
  };
}

export function useGuestBlock(
  programItemId: string,
  enabled: boolean,
): TrainingSource {
  const [block, setBlock] = useState<TrainingBlock | null>(null);
  const [missing, setMissing] = useState(false);
  const request = trpc.guest.block.useMutation();
  const { mutateAsync } = request;
  const started = useRef(false);

  const load = useCallback(async () => {
    const session = getGuestSession();
    const items = session.program?.items ?? [];
    const index = items.findIndex((item) => item.id === programItemId);
    const item = items[index];
    if (!session.program || !item) {
      setMissing(true);
      return;
    }
    const nextItem =
      items
        .slice(index + 1)
        .find((next) => next.status !== "done" && next.status !== "skipped") ??
      null;
    const attempted = guestAttempts(session, programItemId).map((a) => a.ref);
    const inThisBlock = new Set(attempted);
    try {
      const filled = await mutateAsync({
        // The server rejects anything that does not open on the board.
        activityType: item.activityType as GuestBlockInput["activityType"],
        params: item.params,
        dueItemRefs: item.dueItemRefs,
        level: session.program.level,
        targetFocus: session.constraints?.formatPrefs.targetFocus,
        attemptedRefs: attempted,
        seenRefs: guestAttempts(session).flatMap((a) =>
          a.kind === "puzzle" && !inThisBlock.has(a.ref) ? [a.ref] : [],
        ),
      });
      setBlock({ ...filled, item, nextItem });
    } catch {
      // The mutation keeps the error for the page.
    }
  }, [mutateAsync, programItemId]);

  useEffect(() => {
    if (!enabled || started.current) return;
    started.current = true;
    void load();
  }, [enabled, load]);

  const record = useCallback<TrainingSource["record"]>(
    (position, { correct, solveTimeMs }) => {
      recordGuestAttempt(programItemId, {
        kind: position.kind === "endgame" ? "endgame" : "puzzle",
        ref: position.id,
        correct,
        solveTimeMs: Math.round(solveTimeMs),
      });
    },
    [programItemId],
  );
  const close = useCallback<TrainingSource["close"]>(
    (status) => void updateGuestProgramItemStatus(programItemId, status),
    [programItemId],
  );

  return useMemo(
    () => ({
      block,
      loading: !block && !missing && !request.error,
      error: request.error,
      reload: () => void load(),
      saving: SAVED,
      retrySave: () => undefined,
      record,
      close,
    }),
    [block, close, load, missing, record, request.error],
  );
}
