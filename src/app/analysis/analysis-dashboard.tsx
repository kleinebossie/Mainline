"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, FileUp, RefreshCw } from "lucide-react";

import { ManualGameImport } from "@/app/analysis/manual-game-import";
import { useGames, type ListedGame } from "@/app/analysis/use-games";
import { useGameScan } from "@/app/analysis/use-game-scan";
import { ConnectAccounts } from "@/app/connections/connect-accounts";
import type { useConnections } from "@/app/connections/use-connections";
import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { StatusMessage } from "@/components/ui/status-message";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatGameDate, platformLabel, resultLabel } from "@/lib/format-game";
import { trpc } from "@/lib/trpc/react";
import { cn } from "@/lib/utils";

/** Enough games for the planner to see a pattern, few enough to finish in one sitting. */
const SCAN_BATCH = 10;

const FILTERS = [
  { value: "all", label: "All" },
  { value: "win", label: "Wins" },
  { value: "loss", label: "Losses" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

export function AnalysisDashboard() {
  const { games, connections, loadError, reload, sync, syncing, syncError } =
    useGames();
  const hasAccount = connections.accounts && connections.accounts.length > 0;
  const [filter, setFilter] = useState<Filter>("all");
  const [importing, setImporting] = useState(false);

  if (loadError) {
    return (
      <ErrorNotice
        error={loadError}
        heading="Your games did not load"
        message="Mainline could not load your games. Try again."
        onRetry={reload}
      />
    );
  }

  const importSheet = (
    <ManualGameImport
      open={importing}
      onOpenChange={setImporting}
      onImported={reload}
    />
  );

  if (games === null || hasAccount === null || (syncing && !games.length)) {
    return (
      <StatusMessage tone="loading">
        {syncing ? "Getting your recent games…" : "Loading your games…"}
      </StatusMessage>
    );
  }

  const syncNotice = syncError != null && (
    <ErrorNotice
      error={Array.isArray(syncError) ? undefined : syncError}
      heading="No new games"
      message="The chess site did not send your games. The games below are unchanged."
      onRetry={sync}
      retrying={syncing}
    />
  );

  if (games.length === 0) {
    return (
      <>
        {syncNotice}
        <NoGames
          hasAccount={hasAccount}
          connections={connections}
          syncing={syncing}
          onSync={sync}
          onImport={() => setImporting(true)}
        />
        {importSheet}
      </>
    );
  }

  const shown = games.filter(
    (game) => filter === "all" || game.result === filter,
  );
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={filter}
          onValueChange={(value) => setFilter(value as Filter)}
        >
          <TabsList aria-label="Show">
            {FILTERS.map(({ value, label }) => (
              <TabsTrigger key={value} value={value}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="flex gap-1">
          {hasAccount && (
            <Button variant="quiet" size="sm" onClick={sync} disabled={syncing}>
              <RefreshCw
                aria-hidden
                className={cn(
                  "h-4 w-4",
                  syncing && "animate-spin motion-reduce:animate-none",
                )}
              />
              {syncing ? "Checking…" : "New games"}
            </Button>
          )}
          <Button variant="quiet" size="sm" onClick={() => setImporting(true)}>
            <FileUp className="h-4 w-4" aria-hidden />
            Add PGN
          </Button>
        </div>
      </div>
      {syncNotice}
      <ScanPrompt games={games} onScanned={reload} />
      {shown.length > 0 ? (
        <ul className="divide-y divide-line overflow-hidden rounded-md border border-line bg-paper-raised">
          {shown.map((game) => (
            <GameRow key={game.id} game={game} />
          ))}
        </ul>
      ) : (
        <p className="py-8 text-center text-graphite">
          No {filter === "win" ? "wins" : "losses"} in your recent games.
        </p>
      )}
      {importSheet}
    </div>
  );
}

const RESULT_DOT: Record<string, string> = {
  win: "bg-evergreen",
  loss: "bg-clay",
};

function GameRow({ game }: { game: ListedGame }) {
  return (
    <li>
      <Link
        href={`/analysis/${encodeURIComponent(game.id)}`}
        className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-ink/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span
          aria-hidden
          className={cn(
            "h-2.5 w-2.5 shrink-0 rounded-full",
            RESULT_DOT[game.result ?? ""] ?? "bg-graphite/40",
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-ink">
            {resultLabel(game.result)} against {game.opponent ?? "an opponent"}
            {game.opponentRating != null && (
              <span className="font-normal text-graphite">
                {" "}
                ({game.opponentRating})
              </span>
            )}
          </span>
          <span className="block truncate text-sm text-graphite">
            {[
              formatGameDate(game.playedAt, game.platform),
              game.opening,
              platformLabel(game.platform),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-graphite" aria-hidden />
      </Link>
    </li>
  );
}

/** The planner only knows the mistakes in games that Stockfish has read. */
function ScanPrompt({
  games,
  onScanned,
}: {
  games: readonly ListedGame[];
  onScanned: () => void;
}) {
  const utils = trpc.useUtils();
  const { scan, progress, running } = useGameScan();
  const waiting = games.filter((game) => !game.analyzed);
  if (waiting.length === 0 && !running) return null;

  const batch = waiting.slice(0, SCAN_BATCH);
  const start = async () => {
    await scan(batch);
    await utils.analysis.invalidate();
    onScanned();
  };
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-paper-raised p-4 sm:flex-row sm:items-center sm:justify-between">
      <p aria-live="polite" className="text-sm leading-relaxed text-ink">
        {running && progress
          ? `Looking for mistakes in game ${Math.min(progress.done + progress.failed + 1, progress.total)} of ${progress.total}. Keep this page open.`
          : progress?.failed
            ? `${progress.failed} of ${progress.total} games could not be scanned. The others are saved.`
            : `${waiting.length} ${waiting.length === 1 ? "game has" : "games have"} not been scanned. Mainline plans your training around the mistakes it finds.`}
      </p>
      {!running && (
        <Button
          variant="secondary"
          size="sm"
          className="shrink-0"
          onClick={() => void start()}
        >
          {batch.length < waiting.length
            ? `Scan the last ${batch.length}`
            : `Scan ${batch.length === 1 ? "it" : `all ${batch.length}`}`}
        </Button>
      )}
    </div>
  );
}

function NoGames({
  hasAccount,
  connections,
  syncing,
  onSync,
  onImport,
}: {
  hasAccount: boolean;
  connections: ReturnType<typeof useConnections>;
  syncing: boolean;
  onSync: () => void;
  onImport: () => void;
}) {
  return (
    <div className="flex max-w-md flex-col gap-5">
      <p className="leading-relaxed text-graphite">
        {hasAccount
          ? "There are no games here yet. Check again after your next game, or add one yourself."
          : "Connect the account you play on, and your recent games show up here."}
      </p>
      {hasAccount ? (
        <Button className="self-start" onClick={onSync} disabled={syncing}>
          {syncing ? "Checking…" : "Check for games"}
        </Button>
      ) : (
        <ConnectAccounts connections={connections} />
      )}
      <Button variant="quiet" className="-ml-4 self-start" onClick={onImport}>
        <FileUp className="h-4 w-4" aria-hidden />
        Add a game from a PGN file
      </Button>
    </div>
  );
}
