import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EvidenceChip } from "@/components/evidence";
import { JsonLd, PublicShell } from "@/components/public-shell";
import { buttonVariants } from "@/components/ui/button";
import { SITE_URL } from "@/lib/site";
import { PLAN_LEVELS, publicPlan } from "@/server/public-plans";

type Props = { params: Promise<{ level: string }> };

export const dynamicParams = false;
export const generateStaticParams = () =>
  PLAN_LEVELS.map(({ slug }) => ({ level: slug }));

async function readLevel(params: Props["params"]) {
  const { level: slug } = await params;
  return PLAN_LEVELS.find((level) => level.slug === slug) ?? notFound();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, audience } = await readLevel(params);
  return {
    title: `Chess training plan for players ${audience}`,
    description: `What to train if you are rated ${audience}: daily sessions of 20, 45, and 60 minutes, endgames, books, and the evidence behind each choice.`,
    alternates: { canonical: `/training-plan/${slug}` },
  };
}

const roundTo50 = (rating: number) => Math.round(rating / 50) * 50;

export default async function TrainingPlan({ params }: Props) {
  const level = await readLevel(params);
  const { sessions, reasons, endgames, books } = publicPlan(level);
  const index = PLAN_LEVELS.indexOf(level);
  const heading =
    "font-serif text-2xl font-semibold tracking-tight sm:text-3xl";
  return (
    <PublicShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { name: "Training plans", item: `${SITE_URL}/training-plan` },
            {
              name: level.name,
              item: `${SITE_URL}/training-plan/${level.slug}`,
            },
          ].map((entry, position) => ({
            "@type": "ListItem",
            position: position + 1,
            ...entry,
          })),
        }}
      />
      <article className="mx-auto flex max-w-reading flex-col gap-14 px-4 py-12 sm:px-6 sm:py-16">
        <header>
          <Link
            href="/training-plan"
            className="text-sm text-graphite underline underline-offset-4 hover:text-ink"
          >
            All levels
          </Link>
          <h1 className="mt-4 font-serif text-4xl font-semibold tracking-tight sm:text-5xl">
            Chess training plan for players {level.audience}
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-graphite">
            This is a first day with Mainline at this level. It changes as soon
            as the app has seen your games and your answers. The ratings are
            online ratings, and the edges between levels are not sharp.
          </p>
        </header>

        <section className="flex flex-col gap-8">
          <h2 className={heading}>One day, three lengths</h2>
          {sessions.map(({ minutes, blocks }) => (
            <div key={minutes}>
              <h3 className="font-serif text-xl font-semibold">
                {minutes} minutes
              </h3>
              <ol className="mt-3 divide-y divide-line border-y border-line">
                {blocks.map((block) => (
                  <li
                    key={block.activityId}
                    className="flex items-baseline justify-between gap-4 py-3"
                  >
                    <span>
                      <span className="font-medium">{block.label}</span>
                      {block.puzzles && block.puzzleRating && (
                        <span className="block text-sm text-graphite">
                          {block.puzzles} puzzles rated around{" "}
                          {roundTo50(block.puzzleRating)}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums text-graphite">
                      {block.minutes} min
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          <Link
            href="/onboarding"
            className={buttonVariants({ size: "lg", className: "self-start" })}
          >
            Make this plan mine
          </Link>
        </section>

        <section className="flex flex-col gap-6">
          <h2 className={heading}>Why these parts</h2>
          {reasons.map(({ label, text, grade, source }) => (
            <div key={label} className="flex flex-col gap-2">
              <h3 className="font-serif text-xl font-semibold">{label}</h3>
              <p className="leading-relaxed text-graphite">{text}</p>
              <p className="flex flex-wrap items-center gap-3 text-sm text-graphite">
                <EvidenceChip grade={grade} />
                {grade !== "C" && source}
              </p>
            </div>
          ))}
        </section>

        <section className="flex flex-col gap-4">
          <h2 className={heading}>Endgames to win against the engine</h2>
          <ul className="list-disc pl-5 leading-relaxed">
            {endgames.map(({ id, label }) => (
              <li key={id}>{label}</li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-6">
          <h2 className={heading}>Books for this level</h2>
          <ul className="flex flex-col gap-4">
            {books.map(({ id, title, author, why }) => (
              <li key={id}>
                <p className="font-medium">
                  <cite className="font-serif text-lg">{title}</cite>, {author}
                </p>
                <p className="leading-relaxed text-graphite">{why}</p>
              </li>
            ))}
          </ul>
          <p className="text-sm text-graphite">
            Coaches agree on these. No study has compared chess books.
          </p>
        </section>

        <nav aria-label="Other levels" className="flex justify-between gap-4">
          {[PLAN_LEVELS[index - 1], PLAN_LEVELS[index + 1]].map(
            (other, side) =>
              other ? (
                <Link
                  key={other.slug}
                  href={`/training-plan/${other.slug}`}
                  className={buttonVariants({ variant: "outline" })}
                >
                  {other.name}
                </Link>
              ) : (
                <span key={side} />
              ),
          )}
        </nav>
      </article>
    </PublicShell>
  );
}
