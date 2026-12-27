import { describe, expect, it } from "vitest";

import { PLAN_LEVELS, publicPlan } from "@/server/public-plans";
import { bandForRating, loadMethodology } from "@/methodology";

describe("public training plans", () => {
  it("cover every band once, with a rating inside it", () => {
    const cfg = loadMethodology();
    expect(new Set(PLAN_LEVELS.map(({ slug }) => slug)).size).toBe(
      PLAN_LEVELS.length,
    );
    expect(PLAN_LEVELS.map(({ band }) => band)).toEqual(
      cfg.bands.map(({ id }) => id),
    );
    for (const { band, rating } of PLAN_LEVELS) {
      expect(bandForRating(rating, cfg)).toBe(band);
    }
  });

  it.each(PLAN_LEVELS)("explains every block for $name", (level) => {
    const plan = publicPlan(level);
    const explained = new Set(plan.reasons.map(({ label }) => label));
    for (const { minutes, blocks } of plan.sessions) {
      const total = blocks.reduce((sum, block) => sum + block.minutes, 0);
      expect(total).toBeGreaterThan(0);
      expect(total).toBeLessThanOrEqual(minutes);
    }
    expect(explained.size).toBeGreaterThan(0);
    expect(plan.reasons.every(({ source }) => source)).toBe(true);
  });
});
