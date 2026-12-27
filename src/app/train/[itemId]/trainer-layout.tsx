import type { ReactNode } from "react";

import { ErrorNotice } from "@/components/ui/error-notice";
import type { TrainingSource } from "@/app/train/[itemId]/use-training-block";

/** Large enough to fill a phone, small enough that the panel never needs a scroll. */
export const TRAINER_BOARD_CLASS =
  "mx-auto w-full max-w-[min(100%,calc(100dvh-17rem))] lg:max-w-[min(40rem,calc(100dvh-7rem))]";

export function TrainerLayout({
  board,
  children,
}: {
  board: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-center lg:gap-8">
      {board}
      <div className="flex flex-col gap-4">{children}</div>
    </div>
  );
}

/** Training goes on while results save. This only appears when a save fails. */
export function SaveNotice({
  source: { saving, retrySave },
}: {
  source: Pick<TrainingSource, "saving" | "retrySave">;
}) {
  if (saving.error == null) return null;
  return (
    <ErrorNotice
      error={saving.error}
      heading="Result not saved"
      message="Your last result did not reach Mainline. Try again before you leave this page."
      onRetry={retrySave}
      retryLabel="Try saving again"
    />
  );
}
