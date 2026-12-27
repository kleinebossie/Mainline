"use client";

import { useEffect, useState } from "react";

import { LevelChart } from "@/app/progress/level-chart";
import { PastSessions } from "@/app/progress/past-sessions";
import {
  ConsistencyCalendar,
  Effort,
  Ratings,
  Section,
  Skills,
  type RatingFormat,
} from "@/app/progress/progress-sections";
import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { StatusMessage } from "@/components/ui/status-message";
import { WhyButton } from "@/components/ui/why-button";
import { useViewer } from "@/components/viewer";
import { getGuestSession, type GuestSessionData } from "@/lib/guest-session";
import { platformLabel } from "@/lib/format-game";
import { ratingEntriesFromSnapshot } from "@/lib/rating-snapshot";
import { trpc, type RouterOutputs } from "@/lib/trpc/react";

type Summary = RouterOutputs["progress"]["summary"];

const DAY_MS = 86_400_000;
const GUEST_WINDOW_DAYS = 28;

export function ProgressDashboard() {
  const { isGuest } = useViewer();
  return isGuest ? <GuestProgress /> : <AccountProgress />;
}

function AccountProgress() {
  const summary = trpc.progress.summary.useQuery();
  const markSeen = trpc.engagement.markSeen.useMutation({
    onSuccess: () => void summary.refetch(),
  });

  if (summary.error) {
    return (
      <ErrorNotice
        error={summary.error}
        heading="Progress did not load"
        message="Your training is safe. Try loading this page again."
        onRetry={() => void summary.refetch()}
        retrying={summary.isFetching}
      />
    );
  }
  if (!summary.data) {
    return <StatusMessage tone="loading">Loading your progress…</StatusMessage>;
  }

  const data = summary.data;
  const recovery = data.consistency.recoveryEvents[0];
  return (
    <div className="flex flex-col gap-12">
      {recovery && (
        <StatusMessage>
          <p>{recovery.text}</p>
          <Button
            size="sm"
            variant="outline"
            className="mt-3"
            disabled={markSeen.isPending}
            onClick={() =>
              recovery.id && markSeen.mutate({ ids: [recovery.id] })
            }
          >
            Got it
          </Button>
        </StatusMessage>
      )}
      <Effort
        minutes={data.work.minutesLogged}
        blocks={data.work.completedBlocks}
        windowDays={data.work.windowDays}
      />
      <ConsistencyCalendar days={data.consistency.grid} />
      <Section title="Puzzle level">
        <LevelChart levels={data.practiceLevels} />
      </Section>
      <Skills skills={data.skills} />
      <Ratings
        platform={data.rating?.platformLabel ?? null}
        formats={data.rating?.formats ?? []}
      />
      <PastSessions />
      <EvidenceNote evidence={data.evidence} />
    </div>
  );
}

function EvidenceNote({ evidence }: { evidence: Summary["evidence"] }) {
  return (
    <WhyButton
      className="-ml-2 self-start"
      title="How to read this page"
      label="How to read this page"
      items={[
        {
          title: "What counts as progress",
          rationaleText: evidence.progressSurface.text,
          ...evidence.progressSurface,
        },
        {
          title: "Skills",
          rationaleText: evidence.skill.text,
          ...evidence.skill,
        },
        {
          title: "Ratings",
          rationaleText: evidence.ratingNoise.text,
          ...evidence.ratingNoise,
        },
        {
          title: "What we do not promise",
          rationaleText: evidence.expectations.text,
          ...evidence.expectations,
        },
      ]}
    />
  );
}

/** A guest's numbers come from the results saved in this browser. */
function GuestProgress() {
  const [session, setSession] = useState<GuestSessionData | null>(null);
  useEffect(() => setSession(getGuestSession()), []);
  if (!session) {
    return <StatusMessage tone="loading">Loading your progress…</StatusMessage>;
  }

  const since = Date.now() - GUEST_WINDOW_DAYS * DAY_MS;
  const events = session.activityEvents.filter(
    (event) => Date.parse(event.occurredAt) >= since,
  );
  const activeDays = new Set(events.map((e) => e.occurredAt.slice(0, 10)));
  const today = Math.floor(Date.now() / DAY_MS);
  const days = Array.from({ length: GUEST_WINDOW_DAYS }, (_, index) => {
    const date = new Date((today - GUEST_WINDOW_DAYS + 1 + index) * DAY_MS);
    return { date, active: activeDays.has(date.toISOString().slice(0, 10)) };
  });
  const minutes = events.reduce((sum, { payload }) => {
    const { solveTimeMs, minutes: logged } = payload;
    if (typeof solveTimeMs === "number") return sum + solveTimeMs / 60_000;
    return typeof logged === "number" ? sum + logged : sum;
  }, 0);
  const connection = session.connections?.[0];
  const formats: RatingFormat[] = ratingEntriesFromSnapshot(
    connection?.ratings,
  ).map(({ format, rating, rd }) => ({
    format,
    label: format[0]!.toUpperCase() + format.slice(1),
    latest: {
      range: { lower: rating - 2 * (rd ?? 0), upper: rating + 2 * (rd ?? 0) },
    },
    realProgress: false,
    plateau: { reason: "insufficient" },
  }));

  return (
    <div className="flex flex-col gap-12">
      <Effort
        minutes={Math.round(minutes)}
        blocks={
          session.program?.items.filter((item) => item.status === "done")
            .length ?? 0
        }
        windowDays={GUEST_WINDOW_DAYS}
      />
      <ConsistencyCalendar days={days} />
      <Section title="Puzzle level">
        <LevelChart levels={session.program ? [session.program.level] : []} />
      </Section>
      <Ratings
        platform={connection ? platformLabel(connection.platform) : null}
        formats={formats}
      />
    </div>
  );
}
