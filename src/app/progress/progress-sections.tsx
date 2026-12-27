import type { ReactNode } from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";

export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-serif text-xl font-semibold text-ink">{title}</h2>
        {aside && <p className="text-sm text-graphite">{aside}</p>}
      </div>
      {children}
    </section>
  );
}

function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}

export function Effort({
  minutes,
  blocks,
  windowDays,
}: {
  minutes: number;
  blocks: number;
  windowDays: number;
}) {
  return (
    <section>
      <p className="font-serif text-4xl font-semibold text-ink sm:text-5xl">
        {duration(minutes)}
      </p>
      <p className="mt-2 leading-relaxed text-graphite">
        of training in the last {windowDays} days, over {blocks}{" "}
        {blocks === 1 ? "block" : "blocks"}.
      </p>
    </section>
  );
}

/** Weeks as columns, Monday on top. Days are UTC, like the training days themselves. */
export function ConsistencyCalendar({
  days,
}: {
  days: { date: Date; active: boolean }[];
}) {
  const active = days.filter((day) => day.active).length;
  const first = days[0]?.date;
  const offset = first ? (first.getUTCDay() + 6) % 7 : 0;
  return (
    <Section
      title="Days you trained"
      aside={`${active} of the last ${days.length}`}
    >
      <div
        role="img"
        aria-label={`You trained on ${active} of the last ${days.length} days`}
        className="grid grid-flow-col grid-rows-7 gap-1 self-start"
      >
        {days.map((day, index) => (
          <span
            key={day.date.toISOString()}
            style={index === 0 ? { gridRowStart: offset + 1 } : undefined}
            title={`${day.date.toLocaleDateString(undefined, {
              weekday: "short",
              day: "numeric",
              month: "short",
              timeZone: "UTC",
            })}${day.active ? ": trained" : ""}`}
            className={cn(
              "h-4 w-4 rounded-[3px] sm:h-5 sm:w-5",
              day.active ? "bg-evergreen" : "bg-ink/[0.08]",
            )}
          />
        ))}
      </div>
    </Section>
  );
}

const MIN_SKILL_SAMPLE = 3;

export function Skills({
  skills,
}: {
  skills: {
    dimension: string;
    label: string;
    estimate: number;
    uncertainty: number;
    sampleSize: number;
  }[];
}) {
  const measured = skills
    .filter((skill) => skill.sampleSize >= MIN_SKILL_SAMPLE)
    .sort((a, b) => b.sampleSize - a.sampleSize);
  if (measured.length === 0) return null;
  const percent = (value: number) => Math.round(value * 100);
  return (
    <Section title="Skills">
      <ul className="divide-y divide-line border-y border-line">
        {measured.map((skill) => (
          <li
            key={skill.dimension}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3"
          >
            <span className="font-medium text-ink">{skill.label}</span>
            <span className="text-sm tabular-nums text-graphite">
              {percent(skill.estimate)}%, give or take{" "}
              {percent(skill.uncertainty)}
            </span>
            <span
              aria-hidden
              className="col-span-2 h-1.5 overflow-hidden rounded-full bg-ink/[0.08]"
            >
              <span
                className="block h-full rounded-full bg-evergreen"
                style={{
                  width: `${Math.min(100, Math.max(0, percent(skill.estimate)))}%`,
                }}
              />
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export interface RatingFormat {
  format: string;
  label: string;
  latest: { range: { lower: number; upper: number } };
  realProgress: boolean;
  plateau: { reason: "plateau" | "new_high" | "insufficient" };
}

function ratingNote({ realProgress, plateau }: RatingFormat): string {
  if (realProgress) return "Clearly higher than where you started";
  if (plateau.reason === "plateau") return "Steady for a while";
  if (plateau.reason === "new_high") return "Higher than before";
  return "Too early to see a change";
}

export function Ratings({
  platform,
  formats,
}: {
  platform: string | null;
  formats: readonly RatingFormat[];
}) {
  return (
    <Section title="Rating" aside={platform}>
      {formats.length === 0 ? (
        <p className="leading-relaxed text-graphite">
          <Link
            href="/settings#accounts"
            className="text-evergreen-bright underline underline-offset-4"
          >
            Connect Lichess or Chess.com
          </Link>{" "}
          to follow your rating here.
        </p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {formats.map((format) => {
            const lower = Math.round(format.latest.range.lower);
            const upper = Math.round(format.latest.range.upper);
            return (
              <li
                key={format.format}
                className="flex flex-wrap items-baseline justify-between gap-x-4 py-3"
              >
                <span className="font-medium text-ink">{format.label}</span>
                <span className="tabular-nums text-ink">
                  {lower === upper ? lower : `${lower} to ${upper}`}
                </span>
                <span className="w-full text-sm text-graphite">
                  {ratingNote(format)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
