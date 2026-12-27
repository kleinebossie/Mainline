"use client";

import { useRef, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { StatusMessage } from "@/components/ui/status-message";
import { Textarea } from "@/components/ui/textarea";
import { useViewer } from "@/components/viewer";
import { errorMessage } from "@/lib/error-presentation";
import { trpc } from "@/lib/trpc/react";
import type { ProductFeedbackInput } from "@/lib/feedback";

const ISSUES_URL = "https://github.com/kleinebossie/Mainline/issues";

export function ProductFeedback() {
  const { isGuest } = useViewer();
  if (isGuest) {
    return (
      <p className="text-sm leading-relaxed text-graphite">
        Found a problem or have an idea?{" "}
        <a
          href={ISSUES_URL}
          target="_blank"
          rel="noreferrer"
          className="text-evergreen-bright underline underline-offset-4"
        >
          Open an issue on GitHub
        </a>
        , or sign in to write to us from here.
      </p>
    );
  }
  return <FeedbackForm />;
}

function FeedbackForm() {
  const [category, setCategory] =
    useState<ProductFeedbackInput["category"]>("bug");
  const [message, setMessage] = useState("");
  const [contactAllowed, setContactAllowed] = useState(false);
  const requestId = useRef<string | null>(null);
  const submit = trpc.feedback.submitProduct.useMutation({
    onSuccess: () => {
      requestId.current = null;
      setMessage("");
    },
  });

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        requestId.current ??= crypto.randomUUID();
        submit.mutate({
          requestId: requestId.current,
          category,
          message,
          contactAllowed,
        });
      }}
    >
      <Field id="feedback-category" label="What is it about?">
        <Select
          id="feedback-category"
          value={category}
          onChange={(event) =>
            setCategory(event.target.value as ProductFeedbackInput["category"])
          }
        >
          <option value="bug">Something is broken</option>
          <option value="confusing">Something is confusing</option>
          <option value="idea">An idea</option>
          <option value="other">Something else</option>
        </Select>
      </Field>
      <Field id="feedback-message" label="Message">
        <Textarea
          id="feedback-message"
          rows={4}
          maxLength={2000}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
        <input
          type="checkbox"
          checked={contactAllowed}
          onChange={(event) => setContactAllowed(event.target.checked)}
          className="h-5 w-5 accent-[hsl(var(--evergreen))]"
        />
        You may reply to my email address
      </label>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={submit.isPending || !message.trim()}>
          {submit.isPending ? "Sending…" : "Send"}
        </Button>
        <a
          href={ISSUES_URL}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "quiet" })}
        >
          Or use GitHub
        </a>
        {submit.isSuccess && !message && (
          <StatusMessage tone="success">Sent. Thank you.</StatusMessage>
        )}
        {submit.error && (
          <StatusMessage tone="error">
            {errorMessage(
              submit.error,
              "Your message was not sent. Try again.",
            )}
          </StatusMessage>
        )}
      </div>
    </form>
  );
}
