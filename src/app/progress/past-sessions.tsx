"use client";

import { Section } from "@/app/progress/progress-sections";
import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import type {
  ProgramHistoryEntry,
  ProgramHistoryItem,
} from "@/lib/program-history";
import { trpc } from "@/lib/trpc/react";

export interface SessionDay {
  key: string;
  date: Date;
  /** Finished work of every plan that day, then what the last plan left open. */
  items: ProgramHistoryItem[];
  minutes: number;
}

/** A day can have several plans, because a new time budget makes a new plan. */
export function groupByDay(
  entries: readonly ProgramHistoryEntry[],
): SessionDay[] {
  const days = new Map<string, ProgramHistoryEntry[]>();
  for (const entry of entries) {
    const key = (entry.scheduledDate ?? entry.createdAt)
      .toISOString()
      .slice(0, 10);
    days.set(key, [...(days.get(key) ?? []), entry]);
  }
  return [...days].map(([key, plans]) => {
    // Entries arrive newest first.
    const [latest, ...earlier] = plans;
    return {
      key,
      date: new Date(key),
      items: [
        ...earlier
          .reverse()
          .flatMap((plan) => plan.items.filter((i) => i.status === "done")),
        ...latest!.items,
      ],
      minutes: plans.reduce((sum, plan) => sum + (plan.actualMinutes ?? 0), 0),
    };
  });
}

const STATUS: Record<string, string> = { done: "Done", skipped: "Skipped" };

export function PastSessions() {
  const history = trpc.program.history.useInfiniteQuery(
    { limit: 10 },
    { getNextPageParam: (page) => page.nextCursor ?? undefined, retry: false },
  );
  const entries = history.data?.pages.flatMap((page) => page.entries) ?? [];
  const days = groupByDay(entries);

  if (history.error && days.length === 0) {
    return (
      <ErrorNotice
        error={history.error}
        heading="Past sessions did not load"
        message="Try loading them again."
        onRetry={() => void history.refetch()}
        retrying={history.isFetching}
      />
    );
  }
  if (days.length === 0) return null;

  return (
    <Section title="Sessions">
      <ul className="divide-y divide-line border-y border-line">
        {days.map((day) => {
          const done = day.items.filter((i) => i.status === "done").length;
          return (
            <li key={day.key}>
              <details className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-2 [&::-webkit-details-marker]:hidden">
                  <span className="font-medium text-ink">
                    {day.date.toLocaleDateString(undefined, {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                      timeZone: "UTC",
                    })}
                  </span>
                  <span className="text-sm tabular-nums text-graphite">
                    {done} of {day.items.length} blocks
                    {day.minutes >= 1 && ` · ${Math.round(day.minutes)} min`}
                  </span>
                </summary>
                <ul className="flex flex-col gap-2 pb-4">
                  {day.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex justify-between gap-4 text-sm text-graphite"
                    >
                      <span>{item.label}</span>
                      <span className="shrink-0">
                        {STATUS[item.status] ?? "Not done"}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
      {history.hasNextPage && (
        <Button
          variant="outline"
          className="self-start"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? "Loading…" : "Show earlier"}
        </Button>
      )}
    </Section>
  );
}
