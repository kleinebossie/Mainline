"use client";

import { useState, type ChangeEvent } from "react";

import { useConnections } from "@/app/connections/use-connections";
import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useViewer } from "@/components/viewer";
import { writeGuestGamesCache, type GuestCachedGame } from "@/lib/guest-games";
import {
  MANUAL_PGN_MAX_BATCH_BYTES,
  MANUAL_PGN_MAX_GAMES,
} from "@/lib/manual-import";
import { trpc, type RouterOutputs } from "@/lib/trpc/react";
import { cn } from "@/lib/utils";

type Preview = Extract<
  RouterOutputs["import"]["manualPreview"],
  { ok: true }
>["entries"][number];
type ValidGame = Extract<Preview, { status: "valid" }>;
type Color = "w" | "b";

function resultFor(result: string | undefined, color: Color): string | null {
  if (result === "1/2-1/2") return "draw";
  if (result !== "1-0" && result !== "0-1") return null;
  return (result === "1-0") === (color === "w") ? "win" : "loss";
}

function playedAt(date: string | undefined): string | null {
  return date && /^\d{4}\.\d{2}\.\d{2}$/.test(date)
    ? `${date.replaceAll(".", "-")}T12:00:00.000Z`
    : null;
}

/** Paste or open a PGN, say which side you played, done. The rest is in the PGN. */
export function ManualGameImport({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}) {
  const { isGuest } = useViewer();
  const { accounts } = useConnections();
  const utils = trpc.useUtils();
  const [text, setText] = useState("");
  const [colors, setColors] = useState<Record<number, Color>>({});
  const [fileError, setFileError] = useState<string | null>(null);

  const preview = trpc.import.manualPreview.useMutation({
    onSuccess: (result) => {
      if (!result.ok) return;
      const mine = new Set(
        accounts?.map((account) => account.username.toLowerCase()),
      );
      setColors(
        Object.fromEntries(
          result.entries.flatMap((entry): [number, Color][] => {
            if (entry.status !== "valid") return [];
            const { white, black } = entry.metadata;
            if (white && mine.has(white.toLowerCase()))
              return [[entry.index, "w"]];
            if (black && mine.has(black.toLowerCase()))
              return [[entry.index, "b"]];
            return [];
          }),
        ),
      );
    },
  });
  const create = trpc.import.manualCreate.useMutation({
    onSuccess: async (result) => {
      if (!result.ok) return;
      if (isGuest) saveInBrowser(result.entries);
      await utils.analysis.invalidate();
      onImported();
      reset("");
      onOpenChange(false);
    },
  });

  function reset(next: string) {
    setText(next);
    setColors({});
    setFileError(null);
    preview.reset();
    create.reset();
  }

  const entries = preview.data?.ok ? preview.data.entries : [];
  const games = entries.filter(
    (entry): entry is ValidGame => entry.status === "valid",
  );
  const rejected = entries.length - games.length;

  function saveInBrowser(
    saved: Extract<
      RouterOutputs["import"]["manualCreate"],
      { ok: true }
    >["entries"],
  ) {
    const added = saved.flatMap((entry): GuestCachedGame[] => {
      const metadata = games.find((g) => g.index === entry.index)?.metadata;
      const color = colors[entry.index];
      if (entry.status !== "imported" || !("pgn" in entry)) return [];
      const { pgn } = entry;
      if (typeof pgn !== "string") return [];
      if (!metadata || !color) return [];
      return [
        {
          id: entry.gameId,
          pgn,
          platform: "manual",
          color,
          playedAt: playedAt(metadata.date ?? metadata.utcDate),
          result: resultFor(metadata.result, color),
          timeControl: metadata.timeControl ?? null,
          opening: metadata.opening ?? null,
          opponent: (color === "w" ? metadata.black : metadata.white) ?? null,
          event: metadata.event ?? null,
          analyzed: false,
        },
      ];
    });
    writeGuestGamesCache((existing) => [...added, ...existing]);
  }

  async function openFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MANUAL_PGN_MAX_BATCH_BYTES) {
      setFileError(
        `That file is larger than ${MANUAL_PGN_MAX_BATCH_BYTES / 1024} KB. Split it into smaller files.`,
      );
      return;
    }
    try {
      const content = await file.text();
      reset(content);
      preview.mutate(content);
    } catch {
      setFileError("That file could not be read. Try another one.");
    }
  }

  const refused =
    fileError ??
    (preview.data?.ok === false
      ? preview.data.message
      : create.data?.ok === false
        ? create.data.message
        : null);
  const failed = preview.error ? preview : create.error ? create : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Add games</SheetTitle>
          <SheetDescription>
            Paste a PGN or open a file with up to {MANUAL_PGN_MAX_GAMES} games.
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 pt-5">
          {games.length === 0 ? (
            <>
              <Textarea
                aria-label="PGN text"
                rows={8}
                value={text}
                onChange={(event) => reset(event.target.value)}
                placeholder="1. e4 e5 2. Nf3 Nc6"
                className="font-mono"
              />
              <Button
                disabled={preview.isPending || text.trim() === ""}
                onClick={() => preview.mutate(text)}
              >
                {preview.isPending ? "Reading…" : "Continue"}
              </Button>
              <label className="flex min-h-11 cursor-pointer items-center justify-center rounded-sm text-sm font-medium text-graphite transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-ink/[0.05] hover:text-ink">
                Open a PGN file
                <input
                  type="file"
                  accept=".pgn,application/x-chess-pgn,text/plain"
                  className="sr-only"
                  onChange={(event) => void openFile(event)}
                />
              </label>
            </>
          ) : (
            <>
              <h3 className="font-sans text-sm font-semibold text-ink">
                Which side did you play?
              </h3>
              <ul className="flex flex-col gap-4">
                {games.map(({ index, metadata }) => (
                  <li key={index} className="grid grid-cols-2 gap-2">
                    {(["w", "b"] as const).map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-pressed={colors[index] === color}
                        onClick={() =>
                          setColors((current) => ({
                            ...current,
                            [index]: color,
                          }))
                        }
                        className={cn(
                          "min-h-14 min-w-0 rounded-md border px-3 py-2 text-left text-sm text-graphite transition-colors hover:border-ink/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          colors[index] === color
                            ? "border-evergreen"
                            : "border-line",
                        )}
                      >
                        {color === "w" ? "White" : "Black"}
                        <span className="block truncate font-medium text-ink">
                          {(color === "w" ? metadata.white : metadata.black) ??
                            "Unknown player"}
                        </span>
                      </button>
                    ))}
                  </li>
                ))}
              </ul>
              {rejected > 0 && (
                <p className="text-sm text-graphite">
                  {rejected === 1
                    ? "1 game is left out because it is not a complete standard game."
                    : `${rejected} games are left out because they are not complete standard games.`}
                </p>
              )}
              <Button
                disabled={
                  create.isPending || games.some((game) => !colors[game.index])
                }
                onClick={() =>
                  create.mutate({
                    pgnText: text,
                    games: games.map(({ index }) => ({
                      index,
                      color: colors[index],
                    })),
                  })
                }
              >
                {create.isPending
                  ? "Adding…"
                  : games.length === 1
                    ? "Add game"
                    : `Add ${games.length} games`}
              </Button>
              <Button variant="quiet" onClick={() => reset("")}>
                Start over
              </Button>
            </>
          )}
          {refused && (
            <p role="alert" className="text-sm leading-relaxed text-clay">
              {refused}
            </p>
          )}
          {failed && (
            <ErrorNotice
              error={failed.error}
              heading="That did not work"
              message="The games were not added. Try again."
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
