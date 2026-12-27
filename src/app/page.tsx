import type { Metadata } from "next";
import Link from "next/link";

import { LandingHero } from "@/app/landing/hero";
import { EvidenceChip } from "@/components/evidence";
import { JsonLd, PublicShell } from "@/components/public-shell";
import { buttonVariants } from "@/components/ui/button";
import { REPO_URL, SITE_URL } from "@/lib/site";
import { loadMethodology } from "@/methodology";
import { PLAN_LEVELS } from "@/server/public-plans";

const DESCRIPTION =
  "A free chess trainer that reads your Lichess or Chess.com games, finds the moves that cost you, and plans a short session for each day.";

export const metadata: Metadata = {
  title: { absolute: "Mainline: a chess training plan from your own games" },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
};

const STEPS = [
  {
    title: "Mainline reads your games",
    body: "Give your username. Stockfish goes through your recent games on your own device and marks the moves that lost you the most.",
  },
  {
    title: "You get one session a day",
    body: "Say how much time you have, from 10 minutes to an hour. Mainline fills it with puzzles at your level, endgames against the engine, and your own mistakes to solve again.",
  },
  {
    title: "The plan follows your results",
    body: "What you miss comes back a few days later, then less often as you get it right. The level moves with your score.",
  },
];

/** The grade and the source come from the methodology, so they cannot drift from the app. */
const CLAIMS = [
  {
    key: "cepeda2006",
    claim: "Practice spread over days sticks better than cramming.",
    use: "So missed positions come back on later days.",
  },
  {
    key: "southwick2026",
    claim:
      "An hour of practice went with about 3.6 times the rating gain of an hour of games.",
    use: "So no session is only games. The study shows a link, not a cause.",
  },
  {
    key: "stub_open_question",
    claim: "How many puzzles a day is best? Nobody knows.",
    use: "So the number is our guess, and the app tells you that.",
    source: "No study found",
  },
];

const QUESTIONS = [
  {
    question: "Is Mainline free?",
    answer:
      "Yes. There are no ads, no paid plan, and the source code is public under the AGPL license.",
  },
  {
    question: "Do I need an account?",
    answer:
      "No. Without one, your training stays in this browser. Sign in with Lichess or Google to keep it on every device.",
  },
  {
    question: "Will my rating go up?",
    answer:
      "Nobody can promise that. No study has shown that a specific kind of chess training causes rating gains. Mainline uses the best evidence there is and tells you how strong it is.",
  },
  {
    question: "Does it use AI?",
    answer:
      "No chatbot and no language model. Stockfish reads the positions, and fixed rules that you can read in the source code plan the sessions.",
  },
  {
    question: "What does Mainline see of my chess account?",
    answer:
      "Only what is public: your games and ratings. It never asks for your Lichess or Chess.com password.",
  },
];

export default function Home() {
  const { evidenceLedger } = loadMethodology();
  return (
    <PublicShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "WebApplication",
              name: "Mainline",
              url: SITE_URL,
              description: DESCRIPTION,
              applicationCategory: "GameApplication",
              operatingSystem: "Any",
              browserRequirements: "Requires JavaScript",
              isAccessibleForFree: true,
              license: "https://www.gnu.org/licenses/agpl-3.0.html",
              sameAs: REPO_URL,
              offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
            },
            {
              "@type": "FAQPage",
              mainEntity: QUESTIONS.map(({ question, answer }) => ({
                "@type": "Question",
                name: question,
                acceptedAnswer: { "@type": "Answer", text: answer },
              })),
            },
          ],
        }}
      />
      <section className="mx-auto max-w-wide px-4 py-10 sm:px-6 sm:py-16">
        <LandingHero />
      </section>

      <section className="border-t border-line bg-paper-raised">
        <div className="mx-auto max-w-wide px-4 py-16 sm:px-6 sm:py-20">
          <h2 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            How it works
          </h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3 md:gap-10">
            {STEPS.map(({ title, body }) => (
              <li key={title} className="border-t-2 border-ink pt-4">
                <h3 className="font-serif text-xl font-semibold">{title}</h3>
                <p className="mt-2 leading-relaxed text-graphite">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="mx-auto grid max-w-wide gap-10 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-16">
          <div>
            <h2 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
              It tells you how sure it is
            </h2>
            <p className="mt-4 leading-relaxed text-graphite">
              Most chess advice sounds certain. Most of it was never tested.
              Every block in Mainline shows its source and a grade.
            </p>
            <Link
              href="/about#methodology"
              className="mt-4 inline-block text-ink underline underline-offset-4"
            >
              All sources
            </Link>
          </div>
          <ul className="divide-y divide-line border-y border-line">
            {CLAIMS.map(({ key, claim, use, source }) => {
              const entry = evidenceLedger.find((item) => item.key === key)!;
              return (
                <li key={key} className="flex flex-col gap-2 py-6">
                  <p className="font-serif text-xl leading-snug">{claim}</p>
                  <p className="text-graphite">{use}</p>
                  <p className="flex flex-wrap items-center gap-3 text-sm text-graphite">
                    <EvidenceChip grade={entry.grade} />
                    {source ?? entry.source}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="border-t border-line bg-paper-raised">
        <div className="mx-auto max-w-wide px-4 py-16 sm:px-6 sm:py-20">
          <h2 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            See a plan for your level
          </h2>
          <ul className="mt-6 flex flex-wrap gap-2">
            {PLAN_LEVELS.map(({ slug, name }) => (
              <li key={slug}>
                <Link
                  href={`/training-plan/${slug}`}
                  className={buttonVariants({ variant: "outline" })}
                >
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="mx-auto max-w-reading px-4 py-16 sm:px-6 sm:py-20">
          <h2 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            Questions
          </h2>
          <dl className="mt-8 flex flex-col gap-7">
            {QUESTIONS.map(({ question, answer }) => (
              <div key={question}>
                <dt className="font-serif text-xl font-semibold">{question}</dt>
                <dd className="mt-1 leading-relaxed text-graphite">{answer}</dd>
              </div>
            ))}
          </dl>
          <Link
            href="/onboarding"
            className={buttonVariants({ size: "lg", className: "mt-10" })}
          >
            Start training
          </Link>
        </div>
      </section>
    </PublicShell>
  );
}
