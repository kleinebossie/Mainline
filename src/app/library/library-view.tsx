"use client";

import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { useLibrary } from "@/app/library/use-library";
import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { StatusMessage } from "@/components/ui/status-message";
import { WhyButton, type Rationale } from "@/components/ui/why-button";
import { EMPTY_CONSTRAINTS } from "@/lib/constraints";
import { trpc } from "@/lib/trpc/react";
import type { GradedCopy, LibraryView } from "@/server/library";

type Book = LibraryView["books"][number];

/** Everything here is a rule for the player's level, not a finding about the player. */
const why = (title: string, copy: GradedCopy): Rationale => ({
  title,
  rationaleText: copy.text,
  evidenceGrade: copy.grade,
  evidenceTier: copy.tier,
  citationKey: copy.citationKey,
  citationSource: copy.citationSource,
  confidence: "low",
  soften: copy.soften,
  flag: copy.flag,
});

export function Library() {
  const { library, owner } = useLibrary();
  const { data } = library;
  if (library.error && !data) {
    return (
      <ErrorNotice
        error={library.error}
        heading="The library did not load"
        message="Try again."
        onRetry={() => void library.refetch()}
        retrying={library.isFetching}
      />
    );
  }
  if (!data) {
    return <StatusMessage tone="loading">Loading books…</StatusMessage>;
  }
  return (
    <div className="flex flex-col gap-12">
      <section aria-label="Books for your level">
        <ul className="divide-y divide-line border-y border-line">
          {data.books.map((book) => (
            <BookRow key={book.id} book={book} owner={owner} />
          ))}
        </ul>
      </section>
      <Protocol protocol={data.protocol} />
      {data.modality.surfacePhysical && <Modality modality={data.modality} />}
      {data.progress.length > 0 && <Reading progress={data.progress} />}
    </div>
  );
}

function BookRow({
  book,
  owner: { constraints, save, saving, error },
}: {
  book: Book;
  owner: ReturnType<typeof useLibrary>["owner"];
}) {
  const utils = trpc.useUtils();

  async function toggle() {
    const current = constraints ?? EMPTY_CONSTRAINTS;
    const others = current.ownedResources.filter(
      ({ externalRef, label }) =>
        externalRef !== book.id &&
        label.trim().toLowerCase() !== book.title.toLowerCase(),
    );
    const saved = await save({
      ...current,
      ownedResources: book.owned
        ? others
        : [
            ...others,
            { kind: "book", label: book.title, externalRef: book.id },
          ],
    });
    if (saved) await utils.library.get.invalidate();
  }

  return (
    <li className="flex flex-col gap-3 py-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-serif text-lg font-semibold leading-snug text-ink">
            {book.title}
          </h2>
          <p className="text-sm text-graphite">
            {book.author} · {book.category}
          </p>
        </div>
        <Button
          variant={book.owned ? "secondary" : "outline"}
          size="sm"
          className="shrink-0"
          aria-pressed={book.owned}
          aria-label={`I own ${book.title}`}
          disabled={saving || constraints === undefined}
          onClick={() => void toggle()}
        >
          {book.owned && <Check className="h-4 w-4" aria-hidden />}I own this
        </Button>
      </div>
      <p className="max-w-prose leading-relaxed text-ink">{book.why}</p>
      {error && (
        <p role="alert" className="text-sm text-clay">
          That was not saved. Try again.
        </p>
      )}
      <WhyButton
        className="-ml-2 self-start"
        title={book.title}
        items={[
          {
            rationaleText: book.why,
            evidenceGrade: book.evidenceGrade,
            evidenceTier: book.evidenceTier,
            citationKey: book.citationKey,
            citationSource: book.citationSource,
            confidence: "low",
          },
        ]}
      />
    </li>
  );
}

function Block({
  title,
  items,
  children,
}: {
  title: string;
  items?: Rationale[];
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-serif text-2xl font-semibold text-ink">{title}</h2>
      {children}
      {items && (
        <WhyButton className="-ml-2 self-start" title={title} items={items} />
      )}
    </section>
  );
}

function Protocol({
  protocol: { activeRecall, calibration, woodpecker },
}: {
  protocol: LibraryView["protocol"];
}) {
  const { cycles, recommendedMinCycles } = woodpecker;
  return (
    <Block
      title="How to study a chess book"
      items={[
        why("Think before you read", activeRecall),
        why("The right difficulty", calibration),
        ...(cycles.length > 0 ? [why("Repeating a set", woodpecker)] : []),
      ]}
    >
      <ol className="flex max-w-prose list-decimal flex-col gap-3 pl-5 leading-relaxed text-ink marker:text-graphite">
        <li>
          Set up the position and cover the answer. Think for up to{" "}
          {activeRecall.timeLimitMin} minutes, choose a move, then read on.
        </li>
        <li>
          Aim to get about {calibration.targetPct}% right. Below{" "}
          {calibration.lowerPct}% the book is too hard for now. Above{" "}
          {calibration.upperPct}% it is too easy.
        </li>
        <li>Stop when the time for the block is over, and log the chapter.</li>
        {cycles.length > 0 && (
          <li>
            For a tactics book, solve the same set at least{" "}
            {recommendedMinCycles} times. Wait{" "}
            {cycles
              .map(({ intervalDays }) => intervalDays)
              .filter((days) => days > 0)
              .join(", then ")}{" "}
            days between rounds.
          </li>
        )}
      </ol>
    </Block>
  );
}

function Modality({ modality }: { modality: LibraryView["modality"] }) {
  return (
    <Block
      title="Use a real board"
      items={[
        why("Screen or board", modality.split),
        why("Practice games", modality.otb),
      ]}
    >
      <div className="flex max-w-prose flex-col gap-3 leading-relaxed text-ink">
        <p>{modality.physicalBoardAdvice}</p>
        <p>{modality.otbCadence}</p>
      </div>
    </Block>
  );
}

function Reading({ progress }: { progress: LibraryView["progress"] }) {
  return (
    <Block title="Your reading">
      <ul className="divide-y divide-line border-y border-line">
        {progress.map((entry) => (
          <li
            key={entry.resourceRefId}
            className="flex items-baseline justify-between gap-4 py-3"
          >
            <span className="font-medium text-ink">
              {entry.title ?? entry.resourceRefId}
            </span>
            <span className="shrink-0 text-sm tabular-nums text-graphite">
              {[
                entry.position?.chapter != null &&
                  `Chapter ${entry.position.chapter}`,
                entry.totalMinutes > 0 && `${entry.totalMinutes} min`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </Block>
  );
}
