"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import {
  TRAINER_BOARD_CLASS,
  TrainerLayout,
} from "@/app/train/[itemId]/trainer-layout";
import { FocusShell } from "@/components/focus-shell";
import { InteractiveBoard } from "@/components/interactive-board";
import { buttonVariants } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { StatusMessage } from "@/components/ui/status-message";
import { usePuzzleBoard } from "@/components/use-puzzle-board";
import { useViewer } from "@/components/viewer";
import {
  getGuestSession,
  guestLinkedRating,
  saveGuestBaseline,
  saveGuestCalibrationResponses,
} from "@/lib/guest-session";
import { trpc, type RouterOutputs } from "@/lib/trpc/react";

/** Long enough to read the result before the next position arrives. */
const RESULT_MS = 1_100;

type State = RouterOutputs["assessment"]["state"];
type Puzzle = NonNullable<State["activePuzzle"]>;

function guestInput() {
  const session = getGuestSession();
  return {
    responses: session.calibrationResponses ?? [],
    startRating: guestLinkedRating(session),
  };
}

/** Three puzzles, one try each. The server picks the next one from the answers so far. */
export function LevelCheck() {
  const { isGuest } = useViewer();
  const [guest, setGuest] = useState<ReturnType<typeof guestInput>>();
  useEffect(() => {
    if (isGuest) setGuest(guestInput());
  }, [isGuest]);

  const loaded = trpc.assessment.state.useQuery(
    { guest },
    {
      enabled: !isGuest || guest !== undefined,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
    },
  );
  const [advanced, setAdvanced] = useState<State | null>(null);
  const submit = trpc.assessment.submit.useMutation();
  const state = advanced ?? loaded.data;

  async function answer(input: {
    ratingShown: number;
    correct: boolean;
    puzzleId?: string;
  }) {
    try {
      const [next] = await Promise.all([
        submit.mutateAsync({
          ...input,
          guest: isGuest ? guestInput() : undefined,
        }),
        new Promise((resolve) => setTimeout(resolve, RESULT_MS)),
      ]);
      if (next.guestResponses) {
        saveGuestCalibrationResponses(next.guestResponses);
        if (next.completed) {
          saveGuestBaseline({
            ...next.estimate,
            calibratedAt: new Date().toISOString(),
          });
        }
      }
      setAdvanced(next);
    } catch {
      // The notice below offers the same answer again.
    }
  }

  const track = state?.activeTrack;
  return (
    <FocusShell
      title="Level check"
      exitLabel="Skip the level check"
      aside={
        track && (
          <p className="text-sm tabular-nums text-graphite">
            {track.next.itemNumber} of {state.maxItems}
          </p>
        )
      }
    >
      {loaded.error ? (
        <ErrorNotice
          error={loaded.error}
          heading="The level check did not load"
          message="Try again, or skip it and start training."
          onRetry={() => void loaded.refetch()}
          retrying={loaded.isFetching}
        />
      ) : !state ? (
        <StatusMessage tone="loading">Loading the first puzzle…</StatusMessage>
      ) : track && state.activePuzzle ? (
        <LevelPuzzle
          key={state.activePuzzle.puzzleId}
          puzzle={state.activePuzzle}
          first={track.next.itemNumber === 1}
          affordances={state.affordances}
          failure={
            submit.error && {
              error: submit.error,
              retry: () => submit.variables && void answer(submit.variables),
              retrying: submit.isPending,
            }
          }
          onAnswer={(correct) =>
            void answer({
              ratingShown: track.next.ratingTarget,
              correct,
              puzzleId: state.activePuzzle!.puzzleId,
            })
          }
        />
      ) : (
        <LevelResult state={state} />
      )}
    </FocusShell>
  );
}

function LevelPuzzle({
  puzzle,
  first,
  affordances,
  failure,
  onAnswer,
}: {
  puzzle: Puzzle;
  first: boolean;
  affordances: State["affordances"];
  failure: { error: unknown; retry: () => void; retrying: boolean } | null;
  onAnswer: (correct: boolean) => void;
}) {
  const [position] = useState(() => ({
    id: puzzle.puzzleId,
    fen: puzzle.fen,
    line: puzzle.moves.split(" "),
    opensWithOpponent: true,
  }));
  const { board, phase, side } = usePuzzleBoard({
    position,
    oneTry: true,
    onSettled: ({ missed }) => onAnswer(!missed),
  });
  return (
    <TrainerLayout
      board={
        <InteractiveBoard
          {...board}
          showLegalMoveDots={affordances.showLegalMoveDots}
          allowArrows={affordances.allowArrows}
          allowHover={affordances.allowHover}
          className={TRAINER_BOARD_CLASS}
        />
      }
    >
      {failure && (
        <ErrorNotice
          error={failure.error}
          heading="Answer not saved"
          message="Your answer did not reach Mainline. Try again."
          onRetry={failure.retry}
          retrying={failure.retrying}
        />
      )}
      <div aria-live="polite" className="flex min-h-[4.5rem] flex-col gap-1">
        <h1 className="font-serif text-2xl font-semibold text-ink">
          {phase === "solved"
            ? "Solved"
            : phase === "failed"
              ? "Not that move"
              : `${side} to move`}
        </h1>
        <p className="text-sm leading-relaxed text-graphite">
          {first
            ? "Three puzzles set your starting level. You get one try at each, so take your time."
            : "Find the best move."}
        </p>
      </div>
      <Link href="/today" className={buttonVariants({ variant: "quiet" })}>
        Skip the level check
      </Link>
    </TrainerLayout>
  );
}

function LevelResult({ state }: { state: State }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-3xl font-semibold text-ink">
          {state.completed
            ? `You start at about ${state.estimate.tacticalRatingEstimate}`
            : "No puzzles are available right now"}
        </h1>
        <p className="leading-relaxed text-graphite">
          {state.completed
            ? "Three puzzles only give a rough number. It moves with every new puzzle you solve or miss."
            : "You can start training without the level check."}
        </p>
      </div>
      <Link href="/today" className={buttonVariants({ size: "lg" })}>
        Go to today&apos;s session
      </Link>
    </div>
  );
}
