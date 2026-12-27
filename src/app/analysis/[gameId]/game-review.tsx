"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Chess } from "chess.js";

import {
  MomentTrainer,
  type MomentOutcome,
} from "@/app/analysis/[gameId]/moment-trainer";
import {
  useReview,
  type GameReview as Review,
  type ReviewedGame,
  type ReviewResult,
} from "@/app/analysis/[gameId]/use-review";
import { useEngine } from "@/app/analysis/use-engine";
import {
  TRAINER_BOARD_CLASS,
  TrainerLayout,
} from "@/app/train/[itemId]/trainer-layout";
import { FocusShell } from "@/components/focus-shell";
import { InteractiveBoard } from "@/components/interactive-board";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { Field } from "@/components/ui/field";
import { StatusMessage } from "@/components/ui/status-message";
import { Textarea } from "@/components/ui/textarea";
import { WhyButton } from "@/components/ui/why-button";
import { formatGameDate, platformLabel, resultLabel } from "@/lib/format-game";
import { MAX_ANALYSIS_DURATION_SECONDS } from "@/lib/raw-features";
import {
  clearReviewProgress,
  loadReviewProgress,
  saveReviewProgress,
} from "@/lib/review-progress";

/** `itemId` is set when the review belongs to a block of today's session. */
export function GameReview({
  gameId,
  itemId,
}: {
  gameId: string;
  itemId: string | null;
}) {
  const source = useReview(gameId);
  const { state } = source;
  const exit = itemId
    ? { exitHref: "/today", exitLabel: "Leave training" }
    : { exitHref: "/analysis", exitLabel: "Back to Analysis" };

  if (state.status === "ready") {
    return (
      <LoadedReview
        {...exit}
        game={state.game}
        review={state.review}
        isGuest={source.isGuest}
        save={source.save}
        itemId={itemId}
      />
    );
  }
  return (
    <FocusShell title="Game review" {...exit}>
      <div className="mx-auto w-full max-w-md py-8">
        {state.status === "error" ? (
          <ErrorNotice
            error={state.error}
            heading="This game did not open"
            message="Try again, or choose another game."
            onRetry={source.retry}
            secondaryAction={
              <Link
                href="/analysis"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                All games
              </Link>
            }
          />
        ) : (
          <StatusMessage tone="loading">
            {state.status === "scanning"
              ? "Stockfish is reading your game. This takes up to a minute…"
              : "Loading the game…"}
          </StatusMessage>
        )}
      </div>
    </FocusShell>
  );
}

function LoadedReview({
  game,
  review,
  isGuest,
  save,
  itemId,
  exitHref,
  exitLabel,
}: {
  game: ReviewedGame;
  review: Review;
  isGuest: boolean;
  save: ReturnType<typeof useReview>["save"];
  itemId: string | null;
  exitHref: string;
  exitLabel: string;
}) {
  const { moments, why } = review;
  const runEngine = useEngine();
  const [startedAt] = useState(() => Date.now());
  const [saved] = useState(() => loadReviewProgress(game.id));
  const [note, setNote] = useState(saved?.reflectionNote ?? "");
  const [outcomes, setOutcomes] = useState<Record<number, MomentOutcome>>(() =>
    Object.fromEntries(
      (saved?.outcomes ?? []).flatMap(({ ply, correct, bestUci }) =>
        bestUci && moments.some((moment) => moment.ply === ply)
          ? [[ply, { correct, bestUci }]]
          : [],
      ),
    ),
  );
  // Step 0 is the question. The positions follow, then the result.
  const [step, setStep] = useState(() => {
    if (!saved?.outcomes.length) return 0;
    const open = moments.findIndex((moment) => !outcomes[moment.ply]);
    return open < 0 ? moments.length + 1 : open + 1;
  });
  const moment = moments[step - 1];
  const finished = step > moments.length;

  const results = moments.flatMap(({ ply }) =>
    outcomes[ply] ? [{ ply, ...outcomes[ply] }] : [],
  );
  const persist = (next: { note?: string; results?: typeof results }) =>
    saveReviewProgress(game.id, {
      reflectionNote: next.note ?? note,
      outcomes: next.results ?? results,
      stepIndex: step,
    });

  return (
    <FocusShell
      title={game.opponent ? `Game against ${game.opponent}` : "Game review"}
      exitHref={exitHref}
      exitLabel={exitLabel}
      aside={
        !finished && (
          <>
            <WhyButton
              title="Why review it this way"
              items={
                moment
                  ? [why.engineDelay, why.tolerance, why.filter, why.schedule]
                  : [why.recall]
              }
            />
            {moment && (
              <span className="text-sm tabular-nums text-graphite">
                {step} of {moments.length}
              </span>
            )}
          </>
        )
      }
    >
      {finished ? (
        <ReviewDone
          gameId={game.id}
          result={{
            reflectionNote: note,
            outcomes: results,
            durationSeconds: Math.min(
              MAX_ANALYSIS_DURATION_SECONDS,
              Math.round((Date.now() - startedAt) / 1000),
            ),
          }}
          positions={moments.length}
          isGuest={isGuest}
          save={save}
          itemId={itemId}
        />
      ) : moment ? (
        <MomentTrainer
          key={moment.ply}
          moment={moment}
          pgn={game.pgn}
          revealAfterMisses={review.revealAfterMisses}
          runEngine={runEngine}
          nextLabel={
            step === moments.length ? "Finish review" : "Next position"
          }
          onOutcome={(outcome) => {
            setOutcomes((current) => ({ ...current, [moment.ply]: outcome }));
            persist({ results: [...results, { ply: moment.ply, ...outcome }] });
          }}
          onNext={() => setStep(step + 1)}
        />
      ) : (
        <Reflection
          game={game}
          prompt={review.prompt}
          note={note}
          onNote={(next) => {
            setNote(next);
            persist({ note: next });
          }}
          positions={moments.length}
          onContinue={() => setStep(1)}
        />
      )}
    </FocusShell>
  );
}

function finalPosition(pgn: string) {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    return null;
  }
  const last = chess.history({ verbose: true }).at(-1);
  return {
    fen: chess.fen(),
    lastMove: last ? ([last.from, last.to] as const) : null,
  };
}

/** What the player remembers, before the engine says anything. */
function Reflection({
  game,
  prompt,
  note,
  onNote,
  positions,
  onContinue,
}: {
  game: ReviewedGame;
  prompt: string;
  note: string;
  onNote: (note: string) => void;
  positions: number;
  onContinue: () => void;
}) {
  const ending = useMemo(() => finalPosition(game.pgn), [game.pgn]);
  return (
    <TrainerLayout
      board={
        ending && (
          <InteractiveBoard
            {...ending}
            orientation={game.color === "b" ? "black" : "white"}
            disabled
            className={TRAINER_BOARD_CLASS}
          />
        )
      }
    >
      <p className="text-sm text-graphite">
        {[
          resultLabel(game.result),
          platformLabel(game.platform),
          game.playedAt && formatGameDate(game.playedAt, game.platform),
        ]
          .filter(Boolean)
          .join(" · ")}
        {game.url && (
          <>
            {" · "}
            <a
              href={game.url}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4 hover:text-ink"
            >
              Open game
            </a>
          </>
        )}
      </p>
      <Field id="reflection" label={prompt} hint="Optional">
        <Textarea
          id="reflection"
          rows={3}
          maxLength={4000}
          value={note}
          onChange={(event) => onNote(event.target.value)}
        />
      </Field>
      <Button size="lg" onClick={onContinue}>
        {positions === 0
          ? "Continue"
          : positions === 1
            ? "Replay 1 position"
            : `Replay ${positions} positions`}
      </Button>
    </TrainerLayout>
  );
}

function ReviewDone({
  gameId,
  result,
  positions,
  isGuest,
  save,
  itemId,
}: {
  gameId: string;
  result: ReviewResult;
  positions: number;
  isGuest: boolean;
  save: ReturnType<typeof useReview>["save"];
  itemId: string | null;
}) {
  const [saved, setSaved] = useState<{ scheduledCount: number } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [payload] = useState(result);

  async function send() {
    setSaving(true);
    setError(null);
    try {
      setSaved(await save(payload));
      clearReviewProgress(gameId);
    } catch (cause) {
      setError(cause ?? new Error("The review was not saved."));
    }
    setSaving(false);
  }
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void send();
    // Once per finished review.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const found = payload.outcomes.filter(({ correct }) => correct).length;
  const scheduled = saved?.scheduledCount ?? 0;
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-8">
      {error != null && (
        <ErrorNotice
          error={error}
          heading="Review not saved"
          message="Your answers are still in this browser. Try again."
          onRetry={() => void send()}
          retrying={saving}
          retryLabel="Try saving again"
        />
      )}
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-3xl font-semibold text-ink">
          {positions === 0 ? "No big mistakes in this game" : "Review done"}
        </h1>
        <div className="flex flex-col gap-2 leading-relaxed text-graphite">
          {positions === 0 ? (
            <p>
              None of your moves cost enough to be worth replaying at your
              level.
            </p>
          ) : (
            <p>
              You found a better move in {found} of {positions}{" "}
              {positions === 1 ? "position" : "positions"}.
            </p>
          )}
          {scheduled > 0 && (
            <p>
              {scheduled === 1
                ? "The position comes back as practice in a later session."
                : `The ${scheduled} positions come back as practice in later sessions.`}
            </p>
          )}
          {isGuest && positions > 0 && (
            <p>
              <Link
                href="/signin"
                className="text-evergreen-bright underline underline-offset-4"
              >
                Sign in
              </Link>{" "}
              to get positions like these back as practice.
            </p>
          )}
        </div>
      </div>
      {saved ? (
        <Link
          href={
            itemId
              ? `/analysis/session?item=${encodeURIComponent(itemId)}`
              : "/analysis"
          }
          className={buttonVariants({ size: "lg" })}
        >
          {itemId ? "Continue" : "Back to Analysis"}
        </Link>
      ) : (
        <Button size="lg" disabled>
          {saving ? "Saving…" : "Not saved yet"}
        </Button>
      )}
    </div>
  );
}
