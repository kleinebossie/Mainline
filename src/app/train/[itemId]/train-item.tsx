"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { BlockComplete } from "@/app/train/[itemId]/block-complete";
import { EndgameTrainer } from "@/app/train/[itemId]/endgame-trainer";
import { PuzzleTrainer, type Tally } from "@/app/train/[itemId]/puzzle-trainer";
import { SaveNotice } from "@/app/train/[itemId]/trainer-layout";
import {
  useAccountBlock,
  useGuestBlock,
  type TrainingBlock,
  type TrainingSource,
} from "@/app/train/[itemId]/use-training-block";
import { FocusShell } from "@/components/focus-shell";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { StatusMessage } from "@/components/ui/status-message";
import { WhyButton } from "@/components/ui/why-button";
import { useViewer } from "@/components/viewer";

export function TrainItem({ programItemId }: { programItemId: string }) {
  const { isGuest } = useViewer();
  const account = useAccountBlock(programItemId, !isGuest);
  const guest = useGuestBlock(programItemId, isGuest);
  const source = isGuest ? guest : account;
  const { block } = source;

  if (block) return <LoadedBlock block={block} source={source} />;
  return (
    <FocusShell title="Training">
      <div className="mx-auto w-full max-w-md py-8">
        {source.loading ? (
          <StatusMessage tone="loading">Loading block…</StatusMessage>
        ) : (
          <ErrorNotice
            error={source.error}
            heading="Block did not open"
            message="It may belong to an earlier session. Try again, or go back to Today."
            onRetry={source.reload}
            secondaryAction={
              <Link
                href="/today"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                Back to Today
              </Link>
            }
          />
        )}
      </div>
    </FocusShell>
  );
}

function LoadedBlock({
  block,
  source,
}: {
  block: TrainingBlock;
  source: TrainingSource;
}) {
  const { item, solvables, attemptedCount, nextItem } = block;
  // A reload can land here after the last position was saved but before the block closed.
  const alreadyWorked = solvables.length === 0 && attemptedCount > 0;
  const [finished, setFinished] = useState(alreadyWorked);
  const [tally, setTally] = useState<Tally | null>(null);
  const [progress, setProgress] = useState("");
  const { close } = source;

  const closed = useRef(item.status === "done");
  useEffect(() => {
    if (!finished || closed.current) return;
    closed.current = true;
    close("done");
  }, [close, finished]);

  const finish = useCallback((result: Tally) => {
    setTally(result);
    setFinished(true);
  }, []);

  const isEndgame = item.activityType === "endgame_drill";
  const Trainer = isEndgame ? EndgameTrainer : PuzzleTrainer;

  return (
    <FocusShell
      title={item.label}
      aside={
        !finished &&
        solvables.length > 0 && (
          <>
            <WhyButton title={item.label} items={[item]} />
            <span className="text-sm tabular-nums text-graphite">
              {progress}
            </span>
          </>
        )
      }
    >
      {finished ? (
        <BlockComplete
          tally={tally}
          isEndgame={isEndgame}
          nextItem={nextItem}
          source={source}
        />
      ) : solvables.length === 0 ? (
        <EmptyBlock source={source} />
      ) : (
        <Trainer
          block={block}
          source={source}
          onProgress={setProgress}
          onFinish={finish}
        />
      )}
    </FocusShell>
  );
}

/** Nothing left to train here. Closing it counts as a skip, never as work done. */
function EmptyBlock({ source }: { source: TrainingSource }) {
  const router = useRouter();
  const [closing, setClosing] = useState(false);
  const { saving } = source;

  useEffect(() => {
    if (closing && saving.pending === 0) router.push("/today");
  }, [closing, router, saving.pending]);

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-8">
      <SaveNotice source={source} />
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-3xl font-semibold text-ink">
          No positions left
        </h1>
        <p className="leading-relaxed text-graphite">
          Skip this block to move on. It will not count as completed.
        </p>
      </div>
      <Button
        size="lg"
        disabled={closing}
        onClick={() => {
          source.close("skipped");
          setClosing(true);
        }}
      >
        {closing ? "Skipping…" : "Skip block"}
      </Button>
    </div>
  );
}
