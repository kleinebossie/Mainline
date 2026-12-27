import Link from "next/link";

import type { Tally } from "@/app/train/[itemId]/puzzle-trainer";
import type { TrainingSource } from "@/app/train/[itemId]/use-training-block";
import { SaveNotice } from "@/app/train/[itemId]/trainer-layout";
import { Button, buttonVariants } from "@/components/ui/button";
import type { TrainingBlock } from "@/app/train/[itemId]/use-training-block";

function tallyLine({ correct, total }: Tally, isEndgame: boolean): string {
  const missed = total - correct;
  if (isEndgame && total === 1) {
    return missed === 0
      ? "Right on the first try."
      : "Not on the first try. This endgame comes back in a later session.";
  }
  const score = `${correct} of ${total} right on the first try.`;
  if (missed === 0) return score;
  return `${score} ${missed === 1 ? "The one you missed comes" : `The ${missed} you missed come`} back in a later session.`;
}

/** The short stop between blocks: what happened, what is next. */
export function BlockComplete({
  tally,
  isEndgame,
  nextItem,
  source,
}: {
  tally: Tally | null;
  isEndgame: boolean;
  nextItem: TrainingBlock["nextItem"];
  source: Pick<TrainingSource, "saving" | "retrySave">;
}) {
  const saved = source.saving.pending === 0;
  const nextUrl =
    nextItem?.delivery === "internal" && nextItem.url ? nextItem.url : null;

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-8">
      <SaveNotice source={source} />
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-3xl font-semibold text-ink">
          {nextItem ? "Block done" : "Session complete"}
        </h1>
        {tally && tally.total > 0 && (
          <p className="leading-relaxed text-graphite">
            {tallyLine(tally, isEndgame)}
          </p>
        )}
      </div>
      {nextItem && (
        <p className="border-t border-line pt-4 text-ink">
          Next: {nextItem.label}
          {nextItem.estMinutes != null && (
            <span className="text-graphite">
              {" "}
              · {Math.max(1, Math.round(nextItem.estMinutes))} min
            </span>
          )}
        </p>
      )}
      <div className="flex flex-col gap-2">
        {!saved ? (
          <Button size="lg" disabled>
            {source.saving.error == null ? "Saving…" : "Not saved yet"}
          </Button>
        ) : nextUrl ? (
          <>
            <Link href={nextUrl} className={buttonVariants({ size: "lg" })}>
              Continue
            </Link>
            <Link
              href="/today"
              className={buttonVariants({ variant: "quiet" })}
            >
              Back to Today
            </Link>
          </>
        ) : (
          <Link href="/today" className={buttonVariants({ size: "lg" })}>
            Back to Today
          </Link>
        )}
      </div>
    </div>
  );
}
