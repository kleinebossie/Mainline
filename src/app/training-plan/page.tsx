import type { Metadata } from "next";
import Link from "next/link";

import { PublicShell } from "@/components/public-shell";
import { PLAN_LEVELS, publicPlan } from "@/server/public-plans";

export const metadata: Metadata = {
  title: "Chess training plans for every rating",
  description:
    "What to train at your rating, from under 800 to above 2200. Daily sessions of 20, 45, and 60 minutes with the evidence behind each part.",
  alternates: { canonical: "/training-plan" },
};

export default function TrainingPlans() {
  return (
    <PublicShell>
      <div className="mx-auto max-w-reading px-4 py-12 sm:px-6 sm:py-16">
        <h1 className="font-serif text-4xl font-semibold tracking-tight sm:text-5xl">
          Chess training plans by rating
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-graphite">
          What a day of training looks like at each level. These are the
          sessions Mainline gives a new player before it has seen their games.
        </p>
        <ul className="mt-10 divide-y divide-line border-y border-line">
          {PLAN_LEVELS.map((level) => {
            const longest = publicPlan(level).sessions.at(-1)!;
            return (
              <li key={level.slug}>
                <Link
                  href={`/training-plan/${level.slug}`}
                  className="group flex flex-col gap-1 py-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <h2 className="font-serif text-2xl font-semibold underline-offset-4 group-hover:underline">
                    {level.name}
                  </h2>
                  <p className="text-graphite">
                    {longest.blocks.map(({ label }) => label).join(", ")}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </PublicShell>
  );
}
