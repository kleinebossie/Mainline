// Example sessions for the public training-plan pages. The same planner makes them as for a
// new player at that level, so the pages change when the methodology does.

import { generateProgram } from "@/engine/generator";
import {
  loadMethodology,
  rationaleFor,
  recommendBooks,
  type Band,
} from "@/methodology";

export interface PlanLevel {
  slug: string;
  band: Band;
  name: string;
  /** Used in "for players {audience}". */
  audience: string;
  /** A tactical rating in the middle of the band. */
  rating: number;
}

export const PLAN_LEVELS: readonly PlanLevel[] = [
  {
    slug: "under-800",
    band: "u800",
    name: "Under 800",
    audience: "under 800",
    rating: 650,
  },
  {
    slug: "800-1200",
    band: "b800_1200",
    name: "800 to 1200",
    audience: "from 800 to 1200",
    rating: 1000,
  },
  {
    slug: "1200-1600",
    band: "b1200_1600",
    name: "1200 to 1600",
    audience: "from 1200 to 1600",
    rating: 1400,
  },
  {
    slug: "1600-2000",
    band: "b1600_2000",
    name: "1600 to 2000",
    audience: "from 1600 to 2000",
    rating: 1800,
  },
  {
    slug: "2000-2200",
    band: "b2000_2200",
    name: "2000 to 2200",
    audience: "from 2000 to 2200",
    rating: 2100,
  },
  {
    slug: "2200-plus",
    band: "b2200plus",
    name: "2200 and up",
    audience: "above 2200",
    rating: 2300,
  },
];

const SESSION_LENGTHS = [20, 45, 60];

export function publicPlan({ band, rating }: PlanLevel) {
  const cfg = loadMethodology();
  const endgames = cfg.endgameCurriculum.positionsByBand[band] ?? [];
  const sourceOf = (key: string) =>
    cfg.evidenceLedger.find((entry) => entry.key === key)?.source ?? null;
  const sessions = SESSION_LENGTHS.map((minutes) => ({
    minutes,
    blocks: generateProgram({
      band,
      tacticalRating: rating,
      weaknessSignals: [],
      dueItems: endgames.map(({ id }) => ({
        itemRef: id,
        itemType: "endgame",
      })),
      constraints: { minutesPerDay: minutes, formats: ["rapid"] },
      hasUnreviewedGames: true,
      clock: { now: () => 0 },
      config: cfg,
    }).items.map(({ activityId, label, estMinutes, rationaleKey, params }) => ({
      activityId,
      label,
      minutes: estMinutes,
      rationaleKey,
      puzzles: params.track ? (params.count ?? null) : null,
      puzzleRating: params.targetRating ?? null,
    })),
  }));
  const reasons = new Map(
    sessions
      .flatMap(({ blocks }) => blocks)
      .map(({ label, rationaleKey }) => {
        const { value, grade, citationKey } = rationaleFor(rationaleKey, cfg);
        return [
          rationaleKey,
          { label, text: value, grade, source: sourceOf(citationKey) },
        ] as const;
      }),
  );
  return {
    sessions,
    reasons: [...reasons.values()],
    endgames: endgames.map(({ id, label, fen }) => ({ id, label, fen })),
    books: recommendBooks({ band }, cfg),
  };
}
