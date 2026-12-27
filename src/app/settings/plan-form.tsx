"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { StatusMessage } from "@/components/ui/status-message";
import { useConstraints } from "@/components/use-constraints";
import { useViewer } from "@/components/viewer";
import {
  MAX_MINUTES_PER_DAY,
  MIN_MINUTES_PER_DAY,
} from "@/lib/constraint-limits";
import {
  CHESS_FORMATS,
  constraintsInputSchema,
  type ConstraintsInput,
} from "@/lib/constraints";
import { trpc } from "@/lib/trpc/react";
import { cn } from "@/lib/utils";

const FORMAT_LABELS = {
  bullet: "Bullet",
  blitz: "Blitz",
  rapid: "Rapid",
  classical: "Classical",
} as const;

/** Only the choices that change what Today plans. */
export function PlanForm({ initial }: { initial: ConstraintsInput }) {
  const { isGuest } = useViewer();
  const { save, saving, error } = useConstraints();
  const utils = trpc.useUtils();
  const replan = trpc.program.replan.useMutation({
    onSuccess: (program) => {
      utils.program.getToday.setData(undefined, program);
      void utils.program.history.invalidate();
      void utils.library.invalidate();
    },
  });
  const [draft, setDraft] = useState(initial);
  const [minutes, setMinutes] = useState(String(initial.minutesPerDay));
  const [saved, setSaved] = useState(false);

  const change = (next: Partial<ConstraintsInput>) => {
    setDraft((current) => ({ ...current, ...next }));
    setSaved(false);
  };
  const { formats } = draft.formatPrefs;
  const parsed = constraintsInputSchema.safeParse({
    ...draft,
    minutesPerDay: Number(minutes),
  });
  const busy = saving || replan.isPending;

  async function submit() {
    if (!parsed.success || !(await save(parsed.data))) return;
    if (!isGuest) {
      try {
        await replan.mutateAsync();
      } catch {
        return;
      }
    }
    setSaved(true);
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Field
        id="minutes"
        label="Minutes on a training day"
        error={
          parsed.success || formats.length === 0
            ? undefined
            : `Enter ${MIN_MINUTES_PER_DAY} to ${MAX_MINUTES_PER_DAY} minutes.`
        }
      >
        <Input
          id="minutes"
          type="number"
          inputMode="numeric"
          min={MIN_MINUTES_PER_DAY}
          max={MAX_MINUTES_PER_DAY}
          value={minutes}
          onChange={(event) => {
            setMinutes(event.target.value);
            setSaved(false);
          }}
          className="max-w-32"
        />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-ink">
          Time controls you play
        </legend>
        <div className="flex flex-wrap gap-2">
          {CHESS_FORMATS.map((format) => {
            const selected = formats.includes(format);
            return (
              <button
                key={format}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  change({
                    formatPrefs: {
                      ...draft.formatPrefs,
                      formats: CHESS_FORMATS.filter((other) =>
                        other === format ? !selected : formats.includes(other),
                      ),
                    },
                  })
                }
                className={cn(
                  "min-h-11 rounded-md border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-evergreen bg-evergreen/10 text-ink"
                    : "border-line text-graphite hover:border-ink/40 hover:text-ink",
                )}
              >
                {FORMAT_LABELS[format]}
              </button>
            );
          })}
        </div>
        {formats.length === 0 && (
          <p
            role={draft === initial ? undefined : "alert"}
            className={cn(
              "text-sm",
              draft === initial ? "text-graphite" : "text-clay",
            )}
          >
            Pick at least one.
          </p>
        )}
      </fieldset>

      <Field id="target-focus" label="Where you play">
        <Select
          id="target-focus"
          value={draft.formatPrefs.targetFocus}
          onChange={(event) =>
            change({
              formatPrefs: {
                ...draft.formatPrefs,
                targetFocus: event.target
                  .value as ConstraintsInput["formatPrefs"]["targetFocus"],
              },
            })
          }
        >
          <option value="online">Online</option>
          <option value="otb">Over the board</option>
          <option value="hybrid">Both</option>
        </Select>
      </Field>

      <Field id="mix" label="Training mix">
        <Select
          id="mix"
          value={draft.sessionStyle.depthVsBreadth}
          onChange={(event) =>
            change({
              sessionStyle: {
                ...draft.sessionStyle,
                depthVsBreadth: event.target
                  .value as ConstraintsInput["sessionStyle"]["depthVsBreadth"],
              },
            })
          }
        >
          <option value="depth">More work on weak spots</option>
          <option value="balanced">Balanced</option>
          <option value="breadth">More variety</option>
        </Select>
      </Field>

      {(error ?? replan.error) != null && (
        <ErrorNotice
          error={error ?? replan.error}
          heading={error ? "Not saved" : "Saved, but Today did not update"}
          message="Try again."
        />
      )}
      <div className="flex items-center gap-4">
        <Button
          type="submit"
          disabled={!parsed.success || formats.length === 0 || busy}
        >
          {busy ? "Saving…" : "Save plan"}
        </Button>
        {saved && (
          <StatusMessage tone="success">
            Saved. Today&apos;s session is updated.
          </StatusMessage>
        )}
      </div>
    </form>
  );
}
