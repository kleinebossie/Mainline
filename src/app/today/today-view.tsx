"use client";

// Today is one decision: press Start. Everything else on the page is quieter than that.

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, MoreHorizontal } from "lucide-react";

import { BookLogSheet, type BookLog } from "@/app/today/book-log-sheet";
import {
  isClosedItem,
  itemSummary,
  minutesLabel,
  savesItself,
} from "@/app/today/today-copy";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { Input } from "@/components/ui/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { WhyButton, WhySheet } from "@/components/ui/why-button";
import {
  MAX_MINUTES_PER_DAY,
  MIN_MINUTES_PER_DAY,
} from "@/lib/constraint-limits";
import { cn } from "@/lib/utils";
import type { TodayItem, TodayProgram } from "@/server/program";

export type BlockAction = "done" | "skip" | "undo";

export interface TodayViewProps {
  program: TodayProgram;
  minutesPerDay: number | null;
  /** The block whose change is being saved. */
  busyItemId?: string;
  error?: { cause: unknown; retry: () => void } | null;
  onAction: (item: TodayItem, action: BlockAction) => void;
  onChangeTime: (minutes: number) => Promise<boolean>;
  /** Set for guests, whose reading is saved in the browser. */
  onLogBook?: (item: TodayItem, log: BookLog) => void;
  /** Quiet notes between the start card and the list. */
  children?: ReactNode;
}

export function TodayView({
  program,
  minutesPerDay,
  busyItemId,
  error,
  onAction,
  onChangeTime,
  onLogBook,
  children,
}: TodayViewProps) {
  const [timeOpen, setTimeOpen] = useState(false);
  const { items, honesty } = program;
  const next = items.find((item) => !isClosedItem(item)) ?? null;
  const logBook = (item: TodayItem) =>
    onLogBook && ((log: BookLog) => onLogBook(item, log));

  return (
    <div className="flex flex-col gap-8">
      {next ? (
        <StartCard
          items={items}
          next={next}
          busy={busyItemId === next.id}
          onDone={() => onAction(next, "done")}
          onLogBook={logBook(next)}
        />
      ) : (
        <DoneCard items={items} />
      )}

      {error && (
        <ErrorNotice
          error={error.cause}
          heading="Not saved"
          message="Nothing changed. Try again."
          onRetry={error.retry}
        />
      )}
      {children}

      <section aria-label="Today's blocks">
        <ol className="divide-y divide-line border-y border-line">
          {items.map((item, index) => (
            <BlockRow
              key={item.id}
              item={item}
              number={index + 1}
              current={item === next}
              busy={busyItemId === item.id}
              onAction={(action) => onAction(item, action)}
              onLogBook={logBook(item)}
            />
          ))}
        </ol>
        <div className="mt-2 flex justify-end">
          <Button variant="quiet" size="sm" onClick={() => setTimeOpen(true)}>
            Change time
          </Button>
        </div>
      </section>

      <footer className="flex flex-col items-start gap-1 text-sm leading-relaxed text-graphite">
        <p>{honesty.expectations}</p>
        <WhyButton
          className="-ml-2"
          title="What you can expect"
          items={[
            {
              ...honesty.expectationsEvidence,
              confidence: undefined,
              rationaleText: honesty.expectations,
            },
          ]}
        />
      </footer>

      <TimeSheet
        open={timeOpen}
        onOpenChange={setTimeOpen}
        minutes={minutesPerDay}
        started={items.some(isClosedItem)}
        onSubmit={onChangeTime}
      />
    </div>
  );
}

function StartCard({
  items,
  next,
  busy,
  onDone,
  onLogBook,
}: {
  items: TodayItem[];
  next: TodayItem;
  busy: boolean;
  onDone: () => void;
  onLogBook?: (log: BookLog) => void;
}) {
  const closed = items.filter(isClosedItem).length;
  const left = items
    .filter((item) => !isClosedItem(item))
    .reduce((sum, item) => sum + (item.estMinutes ?? 0), 0);

  return (
    <section className="flex flex-col gap-5 rounded-lg border border-line bg-paper-raised p-5 shadow-sheet sm:p-7">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-graphite">
          {closed > 0
            ? `${closed} of ${items.length} blocks done`
            : `${items.length} ${items.length === 1 ? "block" : "blocks"}`}
          {left > 0 && ` · ${minutesLabel(left)}${closed > 0 ? " left" : ""}`}
        </p>
        <Progress
          segments
          value={closed}
          max={items.length}
          aria-label="Blocks finished today"
        />
      </div>
      <div>
        <h2 className="font-serif text-2xl font-semibold text-ink sm:text-3xl">
          {next.label}
        </h2>
        <p className="mt-1 leading-relaxed text-graphite">
          {itemSummary(next)}
        </p>
      </div>
      <PrimaryAction
        item={next}
        label={closed > 0 ? "Continue" : "Start"}
        busy={busy}
        onDone={onDone}
        onLogBook={onLogBook}
      />
    </section>
  );
}

function PrimaryAction({
  item,
  label,
  busy,
  onDone,
  onLogBook,
}: {
  item: TodayItem;
  label: string;
  busy: boolean;
  onDone: () => void;
  onLogBook?: (log: BookLog) => void;
}) {
  const wide = "w-full sm:w-auto sm:min-w-48";
  if (item.activityType === "book") {
    return (
      <BookLogSheet item={item} onLog={onLogBook}>
        <Button size="lg" className={wide}>
          Log reading
        </Button>
      </BookLogSheet>
    );
  }
  if (item.delivery === "internal" && item.url) {
    return (
      <Link
        href={item.url}
        className={cn(buttonVariants({ size: "lg" }), wide, "self-start")}
      >
        {label}
      </Link>
    );
  }
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      {item.externalUrl && (
        <a
          href={item.externalUrl}
          target="_blank"
          rel="noreferrer"
          className={cn(buttonVariants({ size: "lg" }), wide)}
        >
          {item.externalLabel ?? "Open"}
        </a>
      )}
      <Button
        size="lg"
        variant={item.externalUrl ? "outline" : "primary"}
        disabled={busy}
        onClick={onDone}
      >
        {busy ? "Saving…" : "Mark done"}
      </Button>
    </div>
  );
}

function DoneCard({ items }: { items: TodayItem[] }) {
  const done = items.filter((item) => item.status === "done");
  const minutes = done.reduce((sum, item) => sum + (item.estMinutes ?? 0), 0);
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-line bg-paper-raised p-5 shadow-sheet sm:p-7">
      <h2 className="font-serif text-2xl font-semibold text-ink sm:text-3xl">
        {items.length === 0 ? "Nothing planned today" : "Done for today"}
      </h2>
      <p className="leading-relaxed text-graphite">
        {done.length > 0
          ? `${done.length} ${done.length === 1 ? "block" : "blocks"}, about ${minutesLabel(minutes)}. `
          : ""}
        Next session is ready tomorrow.
      </p>
      <Link
        href="/progress"
        className={cn(
          buttonVariants({ variant: "outline" }),
          "mt-3 self-start",
        )}
      >
        See progress
      </Link>
    </section>
  );
}

function BlockRow({
  item,
  number,
  current,
  busy,
  onAction,
  onLogBook,
}: {
  item: TodayItem;
  number: number;
  current: boolean;
  busy: boolean;
  onAction: (action: BlockAction) => void;
  onLogBook?: (log: BookLog) => void;
}) {
  const [whyOpen, setWhyOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const closed = isClosedItem(item);
  const opensHere = !closed && item.delivery === "internal" && item.url;
  const { fitExplanation } = item.params;

  const text = (
    <>
      <span
        className={cn(
          "block font-medium text-ink",
          item.status === "skipped" && "text-graphite line-through",
        )}
      >
        {item.label}
      </span>
      <span className="block text-sm leading-relaxed text-graphite">
        {item.status === "skipped" ? "Skipped" : itemSummary(item)}
      </span>
    </>
  );

  return (
    <li
      aria-current={current ? "step" : undefined}
      className="flex items-center gap-3 py-3"
    >
      <span
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm tabular-nums",
          item.status === "done"
            ? "border-evergreen bg-evergreen text-primary-foreground"
            : current
              ? "border-evergreen font-semibold text-evergreen"
              : "border-line text-graphite",
        )}
      >
        {item.status === "done" ? (
          <Check className="h-4 w-4" aria-label="Done" />
        ) : (
          number
        )}
      </span>
      {opensHere ? (
        <Link href={item.url!} className="min-w-0 flex-1 rounded-sm">
          {text}
        </Link>
      ) : (
        <div className="min-w-0 flex-1">{text}</div>
      )}
      <span className="shrink-0 text-sm tabular-nums text-graphite">
        {minutesLabel(item.estMinutes)}
      </span>
      <Menu>
        <MenuTrigger asChild>
          <Button
            variant="quiet"
            size="icon"
            disabled={busy}
            aria-label={`More for ${item.label}`}
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => setWhyOpen(true)}>Why this?</MenuItem>
          {!closed && item.activityType === "book" && (
            <MenuItem onSelect={() => setLogOpen(true)}>Log reading</MenuItem>
          )}
          {!closed && item.activityType !== "book" && !savesItself(item) && (
            <MenuItem onSelect={() => onAction("done")}>Mark done</MenuItem>
          )}
          {!closed && (
            <MenuItem onSelect={() => onAction("skip")}>Skip</MenuItem>
          )}
          {item.status === "skipped" && (
            <MenuItem onSelect={() => onAction("undo")}>Undo skip</MenuItem>
          )}
        </MenuContent>
      </Menu>
      <WhySheet
        open={whyOpen}
        onOpenChange={setWhyOpen}
        title={item.label}
        items={[
          { ...item, title: "Why this block" },
          ...(fitExplanation
            ? [
                {
                  title: "Why it fits you",
                  rationaleText: fitExplanation.text,
                  evidenceGrade: fitExplanation.evidenceGrade,
                  evidenceTier: fitExplanation.evidenceTier,
                  citationKey: fitExplanation.citationKey,
                  soften: fitExplanation.soften,
                  flag: fitExplanation.flag,
                },
              ]
            : []),
        ]}
      />
      {item.activityType === "book" && (
        <BookLogSheet
          item={item}
          open={logOpen}
          onOpenChange={setLogOpen}
          onLog={onLogBook}
        />
      )}
    </li>
  );
}

const TIME_PRESETS = [10, 20, 30, 45, 60];

function TimeSheet({
  open,
  onOpenChange,
  minutes,
  started,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  minutes: number | null;
  started: boolean;
  onSubmit: (minutes: number) => Promise<boolean>;
}) {
  const [value, setValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const input = value ?? String(minutes ?? "");
  const requested = Number(input);
  const valid =
    Number.isInteger(requested) &&
    requested >= MIN_MINUTES_PER_DAY &&
    requested <= MAX_MINUTES_PER_DAY;

  async function submit() {
    setSaving(true);
    setFailed(false);
    const saved = await onSubmit(requested);
    setSaving(false);
    setFailed(!saved);
    if (!saved) return;
    setValue(null);
    onOpenChange(false);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>How long do you have?</SheetTitle>
          <SheetDescription>
            {started
              ? "Finished blocks stay. The rest is replanned to fit."
              : "Today's session is replanned to fit."}{" "}
            This also updates your daily default.
          </SheetDescription>
        </SheetHeader>
        <form
          className="flex flex-col gap-5 pt-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && !saving) void submit();
          }}
        >
          <div className="flex flex-wrap gap-2">
            {TIME_PRESETS.map((preset) => (
              <Button
                key={preset}
                type="button"
                variant={requested === preset ? "primary" : "outline"}
                aria-pressed={requested === preset}
                onClick={() => setValue(String(preset))}
              >
                {preset}
              </Button>
            ))}
          </div>
          <label className="flex items-center gap-3 text-sm text-ink">
            Minutes per day
            <Input
              type="number"
              inputMode="numeric"
              min={MIN_MINUTES_PER_DAY}
              max={MAX_MINUTES_PER_DAY}
              value={input}
              onChange={(event) => setValue(event.target.value)}
              aria-invalid={!valid}
              className="w-24"
            />
          </label>
          {failed && (
            <p role="alert" className="text-sm text-clay">
              Could not update your session. Try again.
            </p>
          )}
          <Button type="submit" size="lg" disabled={!valid || saving}>
            {saving ? "Planning…" : "Update session"}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
