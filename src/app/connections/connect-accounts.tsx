"use client";

import { useState } from "react";

import {
  useConnections,
  type LinkedAccount,
  type LinkedPlatform,
} from "@/app/connections/use-connections";
import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { Input } from "@/components/ui/input";
import { useViewer } from "@/components/viewer";
import { errorMessage } from "@/lib/error-presentation";

const PLATFORMS: { id: LinkedPlatform; label: string }[] = [
  { id: "lichess", label: "Lichess" },
  { id: "chesscom", label: "Chess.com" },
];

/** One line per platform. Used in setup and in Settings. */
export function ConnectAccounts({
  connections,
}: {
  connections: ReturnType<typeof useConnections>;
}) {
  const { accounts, list, disconnect } = connections;
  if (list.error) {
    return (
      <ErrorNotice
        error={list.error}
        heading="Accounts did not load"
        message="Mainline could not load your linked accounts. Try again."
        onRetry={() => void list.refetch()}
        retrying={list.isFetching}
      />
    );
  }
  return (
    <div className="flex flex-col divide-y divide-line rounded-md border border-line bg-paper-raised">
      {PLATFORMS.map((platform) => (
        <PlatformRow
          key={platform.id}
          platform={platform}
          connections={connections}
          loading={accounts === null}
        />
      ))}
      {disconnect.error && (
        <p role="alert" className="p-4 text-sm text-clay">
          {errorMessage(
            disconnect.error,
            "The account is still linked. Try again.",
          )}
        </p>
      )}
    </div>
  );
}

function PrimaryChoice({
  account,
  onChoose,
}: {
  account: LinkedAccount;
  onChoose: () => void;
}) {
  const { isGuest } = useViewer();
  if (isGuest) return null;
  return account.isPrimary ? (
    <span className="px-3 text-xs text-graphite">Main account</span>
  ) : (
    <Button variant="quiet" size="sm" onClick={onChoose}>
      Make main
    </Button>
  );
}

function PlatformRow({
  platform,
  connections: { accounts, add, disconnect, primary, remove },
  loading,
}: {
  platform: (typeof PLATFORMS)[number];
  connections: ReturnType<typeof useConnections>;
  loading: boolean;
}) {
  const [username, setUsername] = useState("");
  const account = accounts?.find((entry) => entry.platform === platform.id);
  const mine = add.variables?.platform === platform.id;
  const adding = add.isPending && mine;
  const error = mine ? add.error : null;
  const inputId = `${platform.id}-username`;

  if (account && !account.broken) {
    return (
      <div className="flex min-h-[4.5rem] items-center justify-between gap-3 p-4">
        <p className="min-w-0 text-sm text-graphite">
          {platform.label}
          <span className="block truncate text-base font-medium text-ink">
            {account.username}
          </span>
        </p>
        <div className="flex shrink-0 items-center">
          {accounts && accounts.length > 1 && !primary.isPending && (
            <PrimaryChoice
              account={account}
              onChoose={() => primary.mutate({ platform: platform.id })}
            />
          )}
          <Button
            variant="quiet"
            size="sm"
            onClick={() => remove(account)}
            disabled={disconnect.isPending}
            aria-label={`Disconnect ${platform.label}`}
          >
            Disconnect
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-2 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const value = username.trim();
        if (value) add.mutate({ platform: platform.id, username: value });
      }}
    >
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {platform.label} username
      </label>
      <div className="flex gap-2">
        <Input
          id={inputId}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={50}
          disabled={loading || adding}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
        />
        <Button
          type="submit"
          variant="secondary"
          className="shrink-0"
          disabled={loading || add.isPending || !username.trim()}
        >
          {adding ? "Checking…" : "Connect"}
        </Button>
      </div>
      {account?.broken && !error && (
        <p className="text-sm text-clay">
          The link to {account.username} stopped working. Connect it again.
        </p>
      )}
      {error && (
        <p
          id={`${inputId}-error`}
          role="alert"
          className="text-sm leading-relaxed text-clay"
        >
          {errorMessage(error, "The account was not linked. Try again.")}
        </p>
      )}
    </form>
  );
}
