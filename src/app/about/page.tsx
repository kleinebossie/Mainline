import type { Metadata } from "next";
import Link from "next/link";

import { EvidenceChip, GRADE_DETAILS, TIER_NOTE } from "@/components/evidence";
import { PublicShell } from "@/components/public-shell";
import { REPO_URL } from "@/lib/site";
import {
  ACTIVE_METHODOLOGY_VERSION,
  loadMethodology,
  rationaleFor,
} from "@/methodology";

export const metadata: Metadata = {
  title: "About",
  description:
    "What Mainline does, the research behind each part with a grade for how strong it is, and what it stores about you.",
  alternates: { canonical: "/about" },
};

/** The choices a player meets in training, in the order of the topic they belong to. */
const CHOICES = [
  ["redo_failed", "Puzzles you missed come back"],
  ["interleaving", "Puzzle themes are mixed"],
  ["puzzle_difficulty", "Most puzzles are ones you can solve"],
  ["calculation_focus", "Calculation puzzles are hard on purpose"],
  ["analysis_engine_delay", "The engine waits until you have tried"],
  ["analysis_guess_tolerance", "More than one move can be right"],
  ["analyse_own_games", "You review your own games"],
  ["play_games", "Playing is only a part of the plan"],
  ["endgame_focus", "A few endgames, played out"],
  ["weekly_volume", "Short sessions on many days"],
  ["rating_noise", "Small rating changes are noise"],
] as const;

const link = "text-ink underline underline-offset-4";

export default function AboutPage() {
  const cfg = loadMethodology();
  const heading = "font-serif text-3xl font-semibold tracking-tight";
  return (
    <PublicShell>
      <article className="mx-auto flex max-w-reading flex-col gap-16 px-4 py-12 sm:px-6 sm:py-16">
        <header>
          <h1 className="font-serif text-4xl font-semibold tracking-tight sm:text-5xl">
            About Mainline
          </h1>
          <div className="mt-6 flex flex-col gap-4 text-lg leading-relaxed text-graphite">
            <p>
              There are thousands of puzzles, courses, and videos for chess. The
              hard part is to decide what to do today. Mainline decides that for
              you, from your games and your results.
            </p>
            <p className="text-ink">
              No training method has been proven to raise a chess rating. Strong
              players train in certain ways, but that does not show that the
              training made them strong. Mainline follows the best evidence
              there is, and never promises you points.
            </p>
            <p>
              You still play on Lichess or Chess.com. Mainline has no ads, no
              leaderboards, no paid plan, and no language model.{" "}
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className={link}
              >
                The source code is public
              </a>
              .
            </p>
          </div>
        </header>

        <section id="methodology" className="scroll-mt-20">
          <h2 className={heading}>The evidence</h2>
          <p className="mt-4 leading-relaxed text-graphite">
            Each choice has a grade, and you can open it from every training
            block with “Why this?”.
          </p>
          <dl className="mt-6 grid gap-4 sm:grid-cols-2">
            {Object.entries(GRADE_DETAILS).map(([grade, { detail }]) => (
              <div key={grade} className="flex flex-col items-start gap-2">
                <dt>
                  <EvidenceChip grade={grade} />
                </dt>
                <dd className="text-sm leading-relaxed text-graphite">
                  {detail}
                </dd>
              </div>
            ))}
          </dl>
          <ul className="mt-10 divide-y divide-line border-y border-line">
            {CHOICES.map(([key, title]) => {
              const { value, grade, tier, citationKey } = rationaleFor(
                key,
                cfg,
              );
              const source = cfg.evidenceLedger.find(
                (entry) => entry.key === citationKey,
              )?.source;
              return (
                <li key={key} className="flex flex-col gap-2 py-6">
                  <h3 className="font-serif text-xl font-semibold">{title}</h3>
                  <p className="leading-relaxed text-graphite">{value}</p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-graphite">
                    <EvidenceChip grade={grade} />
                    {citationKey === "stub_open_question"
                      ? "No study found."
                      : `${source}. ${TIER_NOTE[tier] ?? ""}`}
                  </p>
                </li>
              );
            })}
          </ul>
          <p className="mt-6 text-sm leading-relaxed text-graphite">
            This is methodology{" "}
            {ACTIVE_METHODOLOGY_VERSION.replace("research-", "")}.{" "}
            <a
              href={`${REPO_URL}/blob/main/planning/METHODOLOGY_CHANGELOG.md`}
              target="_blank"
              rel="noreferrer"
              className={link}
            >
              Every change and all sources
            </a>{" "}
            are on GitHub.
          </p>
        </section>

        <section id="privacy" className="scroll-mt-20">
          <h2 className={heading}>Privacy</h2>
          <div className="mt-4 flex flex-col gap-4 leading-relaxed text-graphite">
            <p>
              <strong className="font-semibold text-ink">
                Without an account
              </strong>
              , your training stays in this browser. The server needs your
              results to plan a session, but does not keep them.
            </p>
            <p>
              <strong className="font-semibold text-ink">
                With an account
              </strong>
              , Mainline stores the name, email address, and picture that your
              sign-in gives it, your chess usernames, your public games and
              ratings, your choices, and your results. It uses them to train
              you.
            </p>
            <p>
              Games come from the public pages of Lichess and Chess.com.
              Mainline never sees your password for those sites, and it cannot
              play or change anything there.
            </p>
            <p>
              Vercel hosts the site and counts visits. Supabase hosts the
              database. Sentry receives error reports, with personal details
              taken out. Nobody buys your data.
            </p>
            <p>
              You can agree to share your results for research. This is off
              until you turn it on. In{" "}
              <Link href="/settings#data" className={link}>
                Settings
              </Link>{" "}
              you can also download everything or delete your account.
            </p>
          </div>
        </section>
      </article>
    </PublicShell>
  );
}
