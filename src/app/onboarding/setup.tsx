"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Check } from "lucide-react";

import { ConnectAccounts } from "@/app/connections/connect-accounts";
import { useConnections } from "@/app/connections/use-connections";
import { FocusShell } from "@/components/focus-shell";
import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { StatusMessage } from "@/components/ui/status-message";
import { useConstraints } from "@/components/use-constraints";
import { useViewer } from "@/components/viewer";
import {
  CHESS_FORMATS,
  EMPTY_CONSTRAINTS,
  type ConstraintsInput,
} from "@/lib/constraints";
import { trackFunnelEvent } from "@/lib/telemetry";
import { cn } from "@/lib/utils";

const STEPS = ["time", "formats", "account"] as const;
type Step = (typeof STEPS)[number];
type Format = ConstraintsInput["formatPrefs"]["formats"][number];

const TIME_CHOICES = [10, 20, 30, 45, 60];

const FORMAT_LABELS: Record<Format, { label: string; detail: string }> = {
  bullet: { label: "Bullet", detail: "under 3 minutes" },
  blitz: { label: "Blitz", detail: "3 to 10 minutes" },
  rapid: { label: "Rapid", detail: "10 to 60 minutes" },
  classical: { label: "Classical", detail: "an hour or more" },
};

/** One question per screen. The step lives in the URL, so the back button works. */
export function Setup() {
  const { isGuest } = useViewer();
  const { constraints, query } = useConstraints();
  const params = useSearchParams();
  const requested = params.get("step") as Step;
  const step = STEPS.includes(requested) ? requested : "time";
  const index = STEPS.indexOf(step);

  return (
    <FocusShell
      title="Set up Mainline"
      exitHref={isGuest ? "/" : null}
      exitLabel="Leave setup"
      aside={
        <p className="text-sm tabular-nums text-graphite">
          {index + 1} of {STEPS.length}
        </p>
      }
    >
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 py-4 sm:justify-center sm:py-8">
        {query.error ? (
          <ErrorNotice
            error={query.error}
            heading="Setup did not load"
            message="Mainline could not load your saved choices. Try again."
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : constraints === undefined ? (
          <StatusMessage tone="loading">Loading…</StatusMessage>
        ) : (
          <Questions
            initial={constraints ?? EMPTY_CONSTRAINTS}
            step={step}
            isGuest={isGuest}
          />
        )}
      </div>
    </FocusShell>
  );
}

const goTo = (step: Step) =>
  window.history.pushState(null, "", `/onboarding?step=${step}`);

function Questions({
  initial,
  step,
  isGuest,
}: {
  initial: ConstraintsInput;
  step: Step;
  isGuest: boolean;
}) {
  const [minutes, setMinutes] = useState(initial.minutesPerDay);
  const [formats, setFormats] = useState<Format[]>(initial.formatPrefs.formats);
  const { save, saving, error } = useConstraints();

  async function saveChoices() {
    const next: ConstraintsInput = {
      ...initial,
      minutesPerDay: minutes,
      formatPrefs: {
        ...initial.formatPrefs,
        formats: CHESS_FORMATS.filter((format) => formats.includes(format)),
      },
    };
    if (!(await save(next))) return;
    trackFunnelEvent("onboarding_completed", {
      minutesPerDay: next.minutesPerDay,
      daysPerWeek: next.daysPerWeek,
      primaryFormat: next.formatPrefs.formats.at(-1) ?? "rapid",
      isGuest,
    });
    goTo("account");
  }

  if (step === "account") return <AccountQuestion />;

  if (step === "formats") {
    return (
      <Question
        title="What do you play?"
        detail="Pick every time control you play often."
        back="time"
      >
        <div className="flex flex-col gap-2">
          {CHESS_FORMATS.map((format) => {
            const selected = formats.includes(format);
            return (
              <Choice
                key={format}
                selected={selected}
                multiple
                onClick={() =>
                  setFormats(
                    selected
                      ? formats.filter((other) => other !== format)
                      : [...formats, format],
                  )
                }
              >
                {FORMAT_LABELS[format].label}
                <span className="font-normal text-graphite">
                  {FORMAT_LABELS[format].detail}
                </span>
              </Choice>
            );
          })}
        </div>
        {error && (
          <ErrorNotice
            error={error}
            heading="Not saved"
            message="Your choices did not save. Try again."
          />
        )}
        <Button
          size="lg"
          disabled={formats.length === 0 || saving}
          onClick={() => void saveChoices()}
        >
          {saving ? "Saving…" : "Continue"}
        </Button>
      </Question>
    );
  }

  return (
    <Question
      title="How much time do you have for chess on a normal day?"
      detail="You can change this on any day."
    >
      <div className="flex flex-col gap-2">
        {TIME_CHOICES.map((choice) => (
          <Choice
            key={choice}
            selected={choice === minutes}
            onClick={() => {
              setMinutes(choice);
              goTo("formats");
            }}
          >
            {choice === 60 ? "1 hour" : `${choice} minutes`}
          </Choice>
        ))}
      </div>
      {isGuest && (
        <p className="text-sm text-graphite">
          Already have an account?{" "}
          <Link
            href="/signin"
            className="text-evergreen-bright underline underline-offset-4"
          >
            Sign in
          </Link>
        </p>
      )}
    </Question>
  );
}

function AccountQuestion() {
  const router = useRouter();
  const connections = useConnections();
  const linked = connections.accounts?.some((account) => !account.broken);
  const finish = () => router.push("/onboarding/calibration");
  return (
    <Question
      title="Where do you play online?"
      detail="Mainline reads your public games and ratings to find what to train. It never asks for a password."
      back="formats"
    >
      <ConnectAccounts connections={connections} />
      <Button size="lg" variant={linked ? "primary" : "quiet"} onClick={finish}>
        {linked ? "Continue" : "Skip this"}
      </Button>
    </Question>
  );
}

function Question({
  title,
  detail,
  back,
  children,
}: {
  title: string;
  detail: string;
  back?: Step;
  children: ReactNode;
}) {
  return (
    <>
      {back && (
        <Button
          variant="quiet"
          size="sm"
          className="-ml-3 self-start"
          onClick={() => goTo(back)}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back
        </Button>
      )}
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-3xl font-semibold leading-tight text-ink">
          {title}
        </h1>
        <p className="leading-relaxed text-graphite">{detail}</p>
      </div>
      {children}
    </>
  );
}

function Choice({
  selected,
  multiple = false,
  onClick,
  children,
}: {
  selected: boolean;
  multiple?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex min-h-14 items-center gap-3 rounded-md border bg-paper-raised px-4 text-left font-medium text-ink transition-colors hover:border-ink/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-paper",
        selected ? "border-evergreen" : "border-line",
      )}
    >
      {multiple && (
        <span
          aria-hidden
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-xs border",
            selected
              ? "border-evergreen bg-evergreen text-primary-foreground"
              : "border-graphite/40",
          )}
        >
          {selected && <Check className="h-3.5 w-3.5" />}
        </span>
      )}
      <span className="flex flex-1 items-baseline justify-between gap-3">
        {children}
      </span>
    </button>
  );
}
