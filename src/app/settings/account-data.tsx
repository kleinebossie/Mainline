"use client";

import { useState } from "react";
import Link from "next/link";

import { Section } from "@/app/settings/section";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorNotice } from "@/components/ui/error-notice";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StatusMessage } from "@/components/ui/status-message";
import { useViewer } from "@/components/viewer";
import { errorMessage } from "@/lib/error-presentation";
import { readGuestGamesCache } from "@/lib/guest-games";
import { clearGuestSession, getGuestSession } from "@/lib/guest-session";
import { trpc } from "@/lib/trpc/react";
import { signOutAction } from "@/server/auth-actions";

function downloadJson(data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `mainline-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function AccountData() {
  const { isGuest } = useViewer();
  return isGuest ? <GuestData /> : <StoredData />;
}

function GuestData() {
  return (
    <Section
      id="data"
      title="Your data"
      description="Your training is stored in this browser and nowhere else. It is gone when you clear the browser's data."
    >
      <div className="flex flex-wrap gap-3">
        <Button
          variant="outline"
          onClick={() =>
            downloadJson({
              exportedAt: new Date().toISOString(),
              session: getGuestSession(),
              games: readGuestGamesCache(),
            })
          }
        >
          Download my data
        </Button>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="quiet">Start over</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Start over?</DialogTitle>
              <DialogDescription>
                This deletes your level, your results, and your games from this
                browser. You cannot undo it.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="danger"
                onClick={() => {
                  clearGuestSession();
                  window.location.assign("/");
                }}
              >
                Delete my training
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <p className="text-sm text-graphite">
        <Link
          href="/signin"
          className="text-evergreen-bright underline underline-offset-4"
        >
          Sign in
        </Link>{" "}
        to keep your training on every device.
      </p>
    </Section>
  );
}

function StoredData() {
  const utils = trpc.useUtils();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);

  async function download() {
    setExporting(true);
    setExportError(null);
    try {
      downloadJson(await utils.account.exportData.fetch());
    } catch (error) {
      setExportError(error);
    }
    setExporting(false);
  }

  return (
    <Section
      id="data"
      title="Your data"
      description={
        <>
          Mainline stores your games, your results, and your plans to train you.{" "}
          <Link
            href="/about#privacy"
            className="underline underline-offset-4 hover:text-ink"
          >
            What is stored and why
          </Link>
        </>
      }
    >
      <ResearchConsent />
      <div className="flex flex-wrap gap-3">
        <Button
          variant="outline"
          disabled={exporting}
          onClick={() => void download()}
        >
          {exporting ? "Preparing…" : "Download my data"}
        </Button>
        <DeleteAccount />
      </div>
      {exportError != null && (
        <StatusMessage tone="error">
          {errorMessage(exportError, "The download failed. Try again.")}
        </StatusMessage>
      )}
    </Section>
  );
}

function ResearchConsent() {
  const consent = trpc.account.researchConsent.useQuery();
  const refresh = { onSuccess: () => consent.refetch() };
  const grant = trpc.account.grantResearchConsent.useMutation(refresh);
  const withdraw = trpc.account.withdrawResearchConsent.useMutation(refresh);
  if (consent.error) {
    return (
      <ErrorNotice
        error={consent.error}
        heading="Your research choice did not load"
        message="Nothing has changed. Try again."
        onRetry={() => void consent.refetch()}
        retrying={consent.isFetching}
      />
    );
  }
  if (!consent.data) return null;
  const { notice, hasActiveGrant, isEligible } = consent.data;
  const failed = grant.error ?? withdraw.error;
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line p-4">
      <h3 className="font-sans text-sm font-semibold text-ink">
        Research (optional)
      </h3>
      <p className="text-sm leading-relaxed text-graphite">
        {isEligible ? notice.withdrawal : notice.summary}
      </p>
      <div className="flex flex-wrap gap-3">
        {!isEligible && (
          <Button
            variant="outline"
            size="sm"
            disabled={grant.isPending}
            onClick={() =>
              grant.mutate({
                affirmOptional: true,
                displayedNoticeVersion: notice.id,
              })
            }
          >
            {hasActiveGrant ? "Agree to the new terms" : "I agree to take part"}
          </Button>
        )}
        {hasActiveGrant && (
          <Button
            variant="outline"
            size="sm"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate()}
          >
            Stop taking part
          </Button>
        )}
      </div>
      {failed && (
        <StatusMessage tone="error">
          {errorMessage(failed, "Your choice was not saved. Try again.")}
        </StatusMessage>
      )}
    </div>
  );
}

function DeleteAccount() {
  const [typed, setTyped] = useState("");
  const remove = trpc.account.deleteAccount.useMutation({
    onSuccess: () => void signOutAction(),
  });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="quiet">Delete my account</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete your account?</DialogTitle>
          <DialogDescription>
            This erases your account, your games, and all your training. You
            cannot undo it.
          </DialogDescription>
        </DialogHeader>
        <Field id="confirm-delete" label="Type DELETE to confirm">
          <Input
            id="confirm-delete"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </Field>
        {remove.error && (
          <StatusMessage tone="error">
            {errorMessage(
              remove.error,
              "Your account was not deleted. Try again.",
            )}
          </StatusMessage>
        )}
        <DialogFooter>
          <Button
            variant="danger"
            disabled={typed !== "DELETE" || remove.isPending}
            onClick={() => remove.mutate()}
          >
            {remove.isPending ? "Deleting…" : "Delete my account"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
