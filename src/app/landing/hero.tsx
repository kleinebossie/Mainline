"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { BoardPlaceholder } from "@/app/landing/board-placeholder";
import type { FoundMoment } from "@/app/landing/moment-reveal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusMessage } from "@/components/ui/status-message";
import { ViewerProvider } from "@/components/viewer";
import { errorMessage } from "@/lib/error-presentation";
import {
  mergeFetchedIntoGuestGamesCache,
  type GuestCachedGame,
} from "@/lib/guest-games";
import { getGuestSession, saveGuestConnection } from "@/lib/guest-session";
import { trackFunnelEvent } from "@/lib/telemetry";
import { trpc, TRPCReactProvider } from "@/lib/trpc/react";
import { cn } from "@/lib/utils";

const HeroPuzzle = dynamic(() => import("@/app/landing/hero-puzzle"), {
  ssr: false,
  loading: () => (
    <div className="pb-14">
      <BoardPlaceholder />
    </div>
  ),
});
const GameFinder = dynamic(() => import("@/app/landing/game-finder"), {
  ssr: false,
  loading: () => (
    <StatusMessage tone="loading">Opening your games…</StatusMessage>
  ),
});
const MomentReveal = dynamic(() => import("@/app/landing/moment-reveal"), {
  ssr: false,
});

const PLATFORMS = [
  { id: "lichess", label: "Lichess" },
  { id: "chesscom", label: "Chess.com" },
] as const;
type Platform = (typeof PLATFORMS)[number]["id"];

interface Loaded {
  username: string;
  games: GuestCachedGame[];
}

/** Signed-in visitors never see this page: next.config.mjs sends them to Today. */
export function LandingHero() {
  return (
    <TRPCReactProvider>
      <ViewerProvider isGuest>
        <Hero />
      </ViewerProvider>
    </TRPCReactProvider>
  );
}

function Hero() {
  const router = useRouter();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [found, setFound] = useState<FoundMoment | null>(null);

  useEffect(() => {
    if (getGuestSession().program) {
      router.replace("/today");
      return;
    }
    trackFunnelEvent("landing_view", { referrer: document.referrer });
  }, [router]);

  const onFound = useCallback((next: FoundMoment) => setFound(next), []);
  const onReset = useCallback(() => setLoaded(null), []);

  if (found) return <MomentReveal {...found} />;
  return (
    <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-16">
      <div className="flex flex-col gap-6">
        <h1 className="text-balance font-serif text-[2.6rem] font-semibold leading-[1.05] tracking-tight text-ink sm:text-6xl">
          Your next chess lesson is in the game you just lost.
        </h1>
        <p className="max-w-xl text-lg leading-relaxed text-graphite">
          Stockfish checks your recent games in your browser and pulls out a
          move that cost you. From there, Mainline plans one short session a
          day. Free and open source.
        </p>
        {loaded ? (
          <GameFinder {...loaded} onFound={onFound} onReset={onReset} />
        ) : (
          <UsernameForm onLoaded={setLoaded} />
        )}
      </div>
      <HeroPuzzle />
    </div>
  );
}

function UsernameForm({ onLoaded }: { onLoaded: (loaded: Loaded) => void }) {
  const [platform, setPlatform] = useState<Platform>("lichess");
  const [username, setUsername] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const { mutateAsync: link } = trpc.connections.add.useMutation();
  const { mutateAsync: fetchGames } =
    trpc.analysis.fetchGuestGames.useMutation();

  async function submit() {
    const name = username.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try {
      const linked = await link({ platform, username: name });
      const games: GuestCachedGame[] = await fetchGames({
        platform,
        username: name,
      });
      saveGuestConnection({
        ...linked,
        status: "active",
        connectedAt: new Date().toISOString(),
      });
      const ids = new Set(games.map((game) => game.id));
      trackFunnelEvent("username_analyzed", {
        platform,
        hasGames: games.length > 0,
      });
      onLoaded({
        username: linked.externalUsername,
        // The cached copy may already hold a scan.
        games: mergeFetchedIntoGuestGamesCache(games).filter(({ id }) =>
          ids.has(id),
        ),
      });
    } catch (cause) {
      setError(cause ?? new Error("Could not load your games."));
      setBusy(false);
    }
  }

  return (
    <form
      className="flex max-w-xl flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <fieldset className="flex gap-1" disabled={busy}>
        <legend className="sr-only">Where do you play?</legend>
        {PLATFORMS.map(({ id, label }) => (
          <label
            key={id}
            className={cn(
              "flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-ring",
              platform === id
                ? "bg-ink/[0.07] text-ink"
                : "text-graphite hover:text-ink",
            )}
          >
            <input
              type="radio"
              name="platform"
              value={id}
              checked={platform === id}
              onChange={() => setPlatform(id)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label="Your username"
          placeholder="Your username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={50}
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "username-error" : undefined}
          className="h-12 text-base sm:h-12 sm:text-base"
        />
        <Button
          type="submit"
          size="lg"
          className="h-12 shrink-0"
          disabled={busy}
        >
          {busy ? "Getting your games…" : "Find my mistake"}
        </Button>
      </div>
      {error != null && (
        <p
          id="username-error"
          role="alert"
          className="text-sm leading-relaxed text-clay"
        >
          {errorMessage(error, "Could not load your games. Try again.")}
        </p>
      )}
      <p className="text-sm text-graphite">
        No account or password needed. Or{" "}
        <Link
          href="/onboarding"
          className="text-ink underline underline-offset-4"
        >
          start without games
        </Link>
        .
      </p>
    </form>
  );
}
