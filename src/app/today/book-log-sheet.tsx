"use client";

import { useRef, useState, type ReactNode } from "react";

import { useLibrary } from "@/app/library/use-library";
import { Button } from "@/components/ui/button";
import { ChoiceGroup, ChoiceGroupItem } from "@/components/ui/choice-group";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { errorMessage } from "@/lib/error-presentation";
import { getGuestSession } from "@/lib/guest-session";
import { trpc } from "@/lib/trpc/react";
import type { TodayItem } from "@/server/program";

/** Self-report, not methodology. The success rates are the middle of each answer. */
const RESULTS = [
  { id: "good", label: "Got most right", rate: 0.85 },
  { id: "mixed", label: "Mixed", rate: 0.65 },
  { id: "hard", label: "Too hard", rate: 0.4 },
] as const;

export interface BookLog {
  resourceRefId: string;
  successRate: number;
  minutes: number;
  chapter?: number;
}

export function BookLogSheet({
  item,
  open,
  onOpenChange,
  onLog,
  children,
}: {
  item: TodayItem;
  /** Saves a guest's log in the browser. Accounts save on the server. */
  onLog?: (log: BookLog) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** An optional button that opens the sheet. */
  children?: ReactNode;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const isOpen = open ?? ownOpen;
  const setOpen = onOpenChange ?? setOwnOpen;
  return (
    <Sheet open={isOpen} onOpenChange={setOpen}>
      {children && <SheetTrigger asChild>{children}</SheetTrigger>}
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Log reading</SheetTitle>
          <SheetDescription>
            Mainline uses this to pick your next chapter.
          </SheetDescription>
        </SheetHeader>
        {isOpen && (
          <BookLogForm
            item={item}
            onLog={onLog}
            onSaved={() => setOpen(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

/** The chapter after the last one a guest logged. Accounts get it from the server. */
function nextGuestChapter(bookId: string | null): number | undefined {
  const last = getGuestSession().activityEvents.findLast(
    ({ type, payload }) =>
      type === "book_session" && payload.resourceRefId === bookId,
  )?.payload.chapter;
  return typeof last === "number" ? last + 1 : undefined;
}

function BookLogForm({
  item,
  onLog,
  onSaved,
}: {
  item: TodayItem;
  onLog?: (log: BookLog) => void;
  onSaved: () => void;
}) {
  const utils = trpc.useUtils();
  const { library } = useLibrary();
  const scheduled = item.bookResource ?? item.params.bookResource ?? null;
  const books = library.data?.books ?? [];
  const options = scheduled
    ? books.filter((book) => book.id === scheduled.id)
    : books.filter((book) => book.owned);

  const [chosenId, setChosenId] = useState<string | null>(null);
  const book = options.find((b) => b.id === chosenId) ?? options[0] ?? null;
  const bookId = book?.id ?? scheduled?.id ?? null;
  const [minutes, setMinutes] = useState(
    String(Math.round(item.params.studyMinutes ?? item.estMinutes ?? 30)),
  );
  const [result, setResult] = useState<string>("good");
  const [chapter, setChapter] = useState<string | null>(null);
  const suggested =
    (onLog && nextGuestChapter(bookId)) ?? book?.nextChapter?.chapter;
  const chapterInput = chapter ?? String(suggested ?? "");
  const requestId = useRef<string | null>(null);

  const log = trpc.library.logSession.useMutation({
    onSuccess: () => {
      void utils.library.get.invalidate();
      void utils.program.getToday.invalidate();
      void utils.program.history.invalidate();
      onSaved();
    },
  });

  if (library.isPending) {
    return <p className="pt-5 text-sm text-graphite">Loading your books…</p>;
  }
  if (!bookId) {
    return (
      <p className="pt-5 text-sm leading-relaxed text-graphite">
        Mark a book as yours in Library first, then log it here.
      </p>
    );
  }

  const duration = Number(minutes);
  const chapterNumber = chapterInput === "" ? undefined : Number(chapterInput);
  const valid =
    minutes !== "" &&
    duration >= 0 &&
    duration <= 600 &&
    (chapterNumber === undefined ||
      (Number.isInteger(chapterNumber) && chapterNumber >= 0));

  return (
    <form
      className="flex flex-col gap-5 pt-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        const { rate } = RESULTS.find((option) => option.id === result)!;
        if (onLog) {
          onLog({
            resourceRefId: bookId,
            successRate: rate,
            minutes: duration,
            chapter: chapterNumber,
          });
          onSaved();
          return;
        }
        requestId.current ??= crypto.randomUUID();
        log.mutate({
          requestId: requestId.current,
          programItemId: item.id,
          resourceRefId: bookId,
          successRate: rate,
          durationMin: duration,
          position: { unitCount: 1, chapter: chapterNumber },
        });
      }}
    >
      {options.length > 1 ? (
        <Field id="book-log-book" label="Book">
          <Select
            id="book-log-book"
            value={bookId}
            onChange={(event) => {
              setChosenId(event.target.value);
              setChapter(null);
            }}
          >
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.title}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <p className="font-medium text-ink">
          {book?.title ?? scheduled?.title}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field
          id="book-log-chapter"
          label="Chapter"
          hint={
            book?.nextChapter &&
            chapterInput === String(book.nextChapter.chapter)
              ? book.nextChapter.title
              : undefined
          }
        >
          <Input
            id="book-log-chapter"
            type="number"
            min={0}
            value={chapterInput}
            onChange={(event) => setChapter(event.target.value)}
          />
        </Field>
        <Field id="book-log-minutes" label="Minutes">
          <Input
            id="book-log-minutes"
            type="number"
            min={0}
            max={600}
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </Field>
      </div>
      <Field label="How did the exercises go?">
        <ChoiceGroup value={result} onValueChange={setResult}>
          {RESULTS.map((option) => (
            <ChoiceGroupItem key={option.id} value={option.id}>
              {option.label}
            </ChoiceGroupItem>
          ))}
        </ChoiceGroup>
      </Field>
      {log.error && (
        <p role="alert" className="text-sm text-clay">
          {errorMessage(log.error, "Not saved. Try again.")}
        </p>
      )}
      <Button type="submit" size="lg" disabled={!valid || log.isPending}>
        {log.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
