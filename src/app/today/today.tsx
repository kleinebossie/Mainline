"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";

import { isClosedItem, isSameUtcDay } from "@/app/today/today-copy";
import { TodayView, type BlockAction } from "@/app/today/today-view";
import { TrainingFeedback } from "@/app/today/training-feedback";
import { useGuestPlan } from "@/app/today/use-guest-plan";
import { ErrorNotice } from "@/components/ui/error-notice";
import { StatusMessage } from "@/components/ui/status-message";
import { useViewer } from "@/components/viewer";
import {
  DEFAULT_GUEST_CONSTRAINTS,
  getGuestSession,
  recordGuestActivityEvent,
  saveGuestConstraints,
  updateGuestProgramItemStatus,
} from "@/lib/guest-session";
import { trackFunnelEvent } from "@/lib/telemetry";
import { trpc } from "@/lib/trpc/react";
import type { TodayItem, TodayProgram } from "@/server/program";

const STATUS_AFTER: Record<BlockAction, "done" | "skipped" | "pending"> = {
  done: "done",
  skip: "skipped",
  undo: "pending",
};

export function Today() {
  const { isGuest } = useViewer();
  return isGuest ? <GuestToday /> : <AccountToday />;
}

function Preparing() {
  return (
    <StatusMessage tone="loading">Planning today&apos;s session…</StatusMessage>
  );
}

function GuestToday() {
  const { session, refresh, build, building, error } = useGuestPlan();
  const stored = session?.program ?? null;
  const program: TodayProgram | null = stored && {
    ...stored,
    createdAt: new Date(stored.createdAt),
    scheduledDate: new Date(stored.scheduledDate),
  };
  useSessionTelemetry(program, true);

  if (!program) {
    return error && !building ? (
      <ErrorNotice
        error={error}
        heading="Could not plan today's session"
        message="Try again."
        onRetry={() => void build()}
      />
    ) : (
      <Preparing />
    );
  }

  return (
    <TodayView
      program={program}
      minutesPerDay={
        (session?.constraints ?? DEFAULT_GUEST_CONSTRAINTS).minutesPerDay
      }
      onAction={(item, action) => {
        updateGuestProgramItemStatus(item.id, STATUS_AFTER[action]);
        if (action === "done") {
          recordGuestActivityEvent({
            type: "block_done",
            programItemId: item.id,
            payload: { activityType: item.activityType },
          });
        }
        refresh();
      }}
      onLogBook={(item, log) => {
        recordGuestActivityEvent({
          type: "book_session",
          programItemId: item.id,
          payload: { ...log },
        });
        updateGuestProgramItemStatus(item.id, "done");
        refresh();
      }}
      onChangeTime={(minutesPerDay) => {
        saveGuestConstraints({
          ...(getGuestSession().constraints ?? DEFAULT_GUEST_CONSTRAINTS),
          minutesPerDay,
        });
        return build();
      }}
    >
      <p className="text-sm leading-relaxed text-graphite">
        Saved in this browser only.{" "}
        <Link
          href="/signin"
          className="text-evergreen-bright underline underline-offset-4"
        >
          Sign in to sync across devices
        </Link>
      </p>
    </TodayView>
  );
}

function AccountToday() {
  const utils = trpc.useUtils();
  const today = trpc.program.getToday.useQuery(undefined, { retry: false });
  const constraints = trpc.constraints.getCurrent.useQuery(undefined, {
    retry: false,
  });
  const { data } = today;
  const program =
    data && isSameUtcDay(data.scheduledDate, new Date()) ? data : null;
  useSessionTelemetry(program, false);

  const generate = trpc.program.generate.useMutation({
    onSuccess: (next) => {
      utils.program.getToday.setData(undefined, next);
      void utils.program.history.invalidate();
    },
  });
  const { mutate: buildSession } = generate;
  // Once per day and visit. A failure waits for the button instead of looping.
  const attempted = useRef(false);
  const missing = today.isSuccess && !program;
  useEffect(() => {
    if (!missing) {
      attempted.current = false;
    } else if (!attempted.current) {
      attempted.current = true;
      buildSession();
    }
  }, [buildSession, missing]);

  const patch = (itemId: string, status: string) => {
    utils.program.getToday.setData(undefined, (current) =>
      current
        ? {
            ...current,
            items: current.items.map((item) =>
              item.id === itemId ? { ...item, status } : item,
            ),
          }
        : current,
    );
    void utils.program.getToday.invalidate();
    void utils.program.history.invalidate();
  };
  const log = trpc.tracker.logOutcome.useMutation({
    onSuccess: (_result, { programItemId, type }) => {
      if (programItemId)
        patch(programItemId, type === "skip" ? "skipped" : "done");
    },
  });
  const undo = trpc.tracker.undoSkip.useMutation({
    onSuccess: (_result, { programItemId }) => patch(programItemId, "pending"),
  });
  const saveConstraints = trpc.constraints.save.useMutation();
  const replan = trpc.program.replan.useMutation();

  const act = (item: TodayItem, action: BlockAction) => {
    log.reset();
    undo.reset();
    if (action === "undo") {
      undo.mutate({ programItemId: item.id });
      return;
    }
    log.mutate({
      requestId: crypto.randomUUID(),
      programItemId: item.id,
      type:
        action === "skip"
          ? "skip"
          : item.activityType === "play_game"
            ? "game_played"
            : "drill_done",
    });
  };

  if (today.error) {
    return (
      <ErrorNotice
        error={today.error}
        heading="Today's session did not load"
        message="Your data is safe. Try again."
        onRetry={() => void today.refetch()}
        retrying={today.isFetching}
      />
    );
  }
  if (!program) {
    return generate.error ? (
      <ErrorNotice
        error={generate.error}
        heading="Could not plan today's session"
        message="Try again."
        onRetry={() => buildSession()}
        retrying={generate.isPending}
      />
    ) : (
      <Preparing />
    );
  }

  const failed = log.error ? log : undo.error ? undo : null;
  return (
    <TodayView
      program={program}
      minutesPerDay={constraints.data?.minutesPerDay ?? null}
      busyItemId={
        log.isPending
          ? log.variables.programItemId
          : undo.isPending
            ? undo.variables.programItemId
            : undefined
      }
      error={
        failed && {
          cause: failed.error,
          // The same request again, so a save that did arrive is not counted twice.
          retry: () =>
            log.error
              ? log.variables && log.mutate(log.variables)
              : undo.variables && undo.mutate(undo.variables),
        }
      }
      onAction={act}
      onChangeTime={async (minutesPerDay) => {
        if (!constraints.data) return false;
        try {
          await saveConstraints.mutateAsync({
            ...constraints.data,
            minutesPerDay,
          });
          void utils.constraints.getCurrent.invalidate();
          utils.program.getToday.setData(undefined, await replan.mutateAsync());
          void utils.program.history.invalidate();
          return true;
        } catch {
          return false;
        }
      }}
    >
      <FreshGameNote items={program.items} />
      <FeedbackPrompt
        programId={program.id}
        refreshKey={program.items.map((item) => item.status).join()}
      />
    </TodayView>
  );
}

function FreshGameNote({ items }: { items: TodayItem[] }) {
  const waiting = items.some(
    (item) => item.activityType === "analyse" && !isClosedItem(item),
  );
  const freshness = trpc.analysis.freshness.useQuery(undefined, {
    enabled: waiting,
    retry: false,
  });
  if (!waiting || !freshness.data?.hasFreshUnreviewed) return null;
  return (
    <p className="text-sm leading-relaxed text-graphite">
      You played recently. Review that game while your thoughts are still fresh.
    </p>
  );
}

function FeedbackPrompt({
  programId,
  refreshKey,
}: {
  programId: string;
  refreshKey: string;
}) {
  const claim = trpc.feedback.claimPrompt.useMutation({ retry: 2 });
  const { mutate } = claim;
  useEffect(() => mutate(), [mutate, refreshKey]);
  return claim.data ? (
    <TrainingFeedback prompt={claim.data} programId={programId} />
  ) : null;
}

function useSessionTelemetry(program: TodayProgram | null, isGuest: boolean) {
  const started = useRef(false);
  const completed = useRef(false);
  useEffect(() => {
    if (!program) return;
    if (!started.current) {
      started.current = true;
      trackFunnelEvent("day1_session_started", { isGuest });
    }
    const allDone =
      program.items.length > 0 &&
      program.items.every((item) => item.status === "done");
    if (allDone && !completed.current) {
      completed.current = true;
      trackFunnelEvent("day1_session_completed", {
        isGuest,
        itemsCompleted: program.items.length,
        totalMinutes: program.items.reduce(
          (sum, item) => sum + (item.estMinutes ?? 0),
          0,
        ),
      });
    }
  }, [isGuest, program]);
}
