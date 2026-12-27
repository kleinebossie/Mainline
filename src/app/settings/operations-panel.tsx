"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StatusMessage } from "@/components/ui/status-message";
import { trpc } from "@/lib/trpc/react";

function utcDay(value: string, fallback: string): Date {
  return new Date(`${value || fallback}T00:00:00.000Z`);
}

export function OperationsPanel() {
  const [researchFrom, setResearchFrom] = useState("");
  const [researchTo, setResearchTo] = useState("");
  const validResearchWindow = Boolean(researchFrom && researchTo);
  const researchExport = trpc.research.controlledExport.useQuery(
    {
      from: utcDay(researchFrom, "1970-01-01"),
      to: utcDay(researchTo, "1970-01-02"),
      maxRecords: 500,
    },
    { enabled: false, retry: false },
  );
  const jobs = trpc.operations.recentJobs.useQuery(undefined, {
    refetchInterval: 30_000,
  });
  const retry = trpc.operations.retryJob.useMutation({
    onSuccess: () => jobs.refetch(),
  });

  async function downloadResearch() {
    const result = await researchExport.refetch();
    if (!result.data) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(result.data, null, 2)], {
        type: "application/json",
      }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "mainline-controlled-research.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-graphite">
          Safe job status only. Payloads and account data are not shown.
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={jobs.isFetching}
          onClick={() => void jobs.refetch()}
        >
          {jobs.isFetching ? "Refreshing…" : "Refresh"}
        </Button>
      </div>

      {jobs.isLoading && (
        <StatusMessage tone="loading">Loading job status…</StatusMessage>
      )}
      {jobs.error && (
        <ErrorNotice
          error={jobs.error}
          heading="Job status unavailable"
          message="Mainline could not load recent operations. Try the status list again."
          onRetry={() => void jobs.refetch()}
          retrying={jobs.isFetching}
        />
      )}
      {retry.error && (
        <ErrorNotice
          error={retry.error}
          heading="Job not retried"
          message="The job stayed in its previous state. Try the retry action again."
        />
      )}
      {jobs.data && jobs.data.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {jobs.data.map((job) => (
            <li
              key={job.id}
              className="flex items-center justify-between gap-4 py-3 text-sm"
            >
              <p className="min-w-0 text-graphite">
                <span className="block font-medium text-ink">{job.kind}</span>
                {job.status} · attempt {job.attempt} ·{" "}
                {job.startedAt.toLocaleString()}
                {job.lockedUntil
                  ? ` · ${job.retryable && job.status === "running" ? "stale since" : "lease until"} ${job.lockedUntil.toLocaleString()}`
                  : ""}
                {job.errorCode ? ` · ${job.errorCode}` : ""}
              </p>
              {job.retryable && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={retry.isPending}
                  onClick={() => retry.mutate({ id: job.id })}
                >
                  {retry.isPending && retry.variables?.id === job.id
                    ? "Retrying…"
                    : "Retry"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-4">
        <div>
          <h3 className="font-sans text-sm font-semibold text-ink">
            Controlled observational export
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-graphite">
            Includes only users consented under the current notice. Rows are
            pseudonymized and support association analysis only, never causal
            claims or automatic methodology changes.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="research-from" label="From date, inclusive (UTC)">
            <Input
              id="research-from"
              type="date"
              value={researchFrom}
              onChange={(event) => setResearchFrom(event.target.value)}
            />
          </Field>
          <Field id="research-to" label="To date, exclusive (UTC)">
            <Input
              id="research-to"
              type="date"
              value={researchTo}
              onChange={(event) => setResearchTo(event.target.value)}
            />
          </Field>
        </div>
        <Button
          variant="outline"
          className="self-start"
          disabled={!validResearchWindow || researchExport.isFetching}
          onClick={() => void downloadResearch()}
        >
          {researchExport.isFetching ? "Preparing…" : "Export consented rows"}
        </Button>
        {researchExport.error && (
          <ErrorNotice
            error={researchExport.error}
            heading="Research export unavailable"
            message="The consent gate, date window, or export configuration prevented this request."
          />
        )}
        {researchExport.data && (
          <p className="text-sm text-graphite">
            {researchExport.data.metadata.returnedRecords} rows prepared.{" "}
            {researchExport.data.metadata.truncated
              ? "The result reached its explicit limit."
              : "The result was not truncated."}
          </p>
        )}
      </div>
    </div>
  );
}
