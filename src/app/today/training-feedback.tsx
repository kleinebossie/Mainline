"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { ChoiceGroup, ChoiceGroupItem } from "@/components/ui/choice-group";
import { Field } from "@/components/ui/field";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { StatusMessage } from "@/components/ui/status-message";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/error-presentation";
import type { TrainingFeedbackInput } from "@/lib/feedback";
import { trpc, type RouterOutputs } from "@/lib/trpc/react";

type Prompt = NonNullable<RouterOutputs["feedback"]["claimPrompt"]>;
type Answers = Pick<
  TrainingFeedbackInput,
  "relevance" | "enjoyment" | "timeFit"
>;

const QUESTIONS: {
  key: keyof Answers;
  label: string;
  options: [value: string, label: string][];
}[] = [
  {
    key: "relevance",
    label: "Did it train something you need?",
    options: [
      ["relevant", "Yes"],
      ["neutral", "Not sure"],
      ["not_relevant", "No"],
    ],
  },
  {
    key: "enjoyment",
    label: "Did you like it?",
    options: [
      ["enjoyed", "Yes"],
      ["neutral", "It was fine"],
      ["not_enjoyed", "No"],
    ],
  },
  {
    key: "timeFit",
    label: "How was the length?",
    options: [
      ["too_short", "Too short"],
      ["fits", "Right"],
      ["too_long", "Too long"],
    ],
  },
];

/** A short, rare question about how the training feels. It never blocks the session. */
export function TrainingFeedback({
  prompt,
  programId,
}: {
  prompt: Prompt;
  programId: string;
}) {
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<Partial<Answers>>({});
  const [comment, setComment] = useState("");
  const requestId = useRef<string | null>(null);
  const submit = trpc.feedback.submitTraining.useMutation({
    onSuccess: () => setOpen(false),
  });

  if (submit.isSuccess) {
    return (
      <p role="status" className="text-sm text-graphite">
        Thanks, that is saved.
      </p>
    );
  }

  function send() {
    const { relevance, enjoyment, timeFit } = answers;
    if (!relevance || !enjoyment || !timeFit) return;
    requestId.current ??= crypto.randomUUID();
    submit.mutate({
      requestId: requestId.current,
      source: prompt.kind === "weekly" ? "weekly_check_in" : "contextual",
      ...(prompt.programItemId
        ? { scope: "item", programItemId: prompt.programItemId }
        : { scope: "program", programId }),
      relevance,
      enjoyment,
      timeFit,
      frictionTags: [],
      ...(comment.trim() ? { comment: comment.trim() } : {}),
    });
  }

  return (
    <>
      <p className="text-sm leading-relaxed text-graphite">
        {prompt.text}{" "}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-evergreen-bright underline underline-offset-4"
        >
          Answer 3 questions
        </button>
      </p>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>How was the training?</SheetTitle>
            <SheetDescription>
              Mainline uses this to choose between exercises that are equally
              good for you.
            </SheetDescription>
          </SheetHeader>
          <form
            className="flex flex-col gap-6 pt-5"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            {QUESTIONS.map(({ key, label, options }) => (
              <div key={key} className="flex flex-col gap-2">
                <p
                  id={`feedback-${key}`}
                  className="text-sm font-medium text-ink"
                >
                  {label}
                </p>
                <ChoiceGroup
                  aria-labelledby={`feedback-${key}`}
                  className="grid-cols-3 gap-2"
                  value={answers[key] ?? ""}
                  onValueChange={(value) =>
                    setAnswers((current) => ({ ...current, [key]: value }))
                  }
                >
                  {options.map(([value, text]) => (
                    <ChoiceGroupItem key={value} value={value}>
                      {text}
                    </ChoiceGroupItem>
                  ))}
                </ChoiceGroup>
              </div>
            ))}
            <Field id="feedback-comment" label="Anything else?" hint="Optional">
              <Textarea
                id="feedback-comment"
                maxLength={1000}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
              />
            </Field>
            {submit.error && (
              <StatusMessage tone="error">
                {errorMessage(submit.error, "That was not saved. Try again.")}
              </StatusMessage>
            )}
            <Button
              type="submit"
              disabled={
                submit.isPending ||
                QUESTIONS.some(({ key }) => answers[key] === undefined)
              }
            >
              {submit.isPending ? "Saving…" : "Send"}
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
