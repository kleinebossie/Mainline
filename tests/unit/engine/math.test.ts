import { describe, expect, it } from "vitest";

import { servoOffset } from "@/engine/math/servo";
import { packToBudget } from "@/engine/math/packing";
import { glickoConfidenceInterval } from "@/engine/math/glicko";
import { runningProportion } from "@/engine/math/estimate";

// Generic Engine math (BUILD.md §2.8). Pure + deterministic (L2), science-free (L1) —
// every number is supplied by the caller, so these tests pin behaviour, not policy.

describe("servoOffset", () => {
  it("returns the seed when measured == target (or no measurement)", () => {
    expect(servoOffset(-150, 0.8, 0.8, 400)).toBe(-150);
  });

  it("raises the offset (harder) when success is above target", () => {
    // -150 + (0.9 - 0.8) * 400 = -110
    expect(servoOffset(-150, 0.9, 0.8, 400)).toBeCloseTo(-110);
  });

  it("lowers the offset (easier) when success is below target", () => {
    // -150 + (0.6 - 0.8) * 400 = -230
    expect(servoOffset(-150, 0.6, 0.8, 400)).toBeCloseTo(-230);
  });
});

describe("packToBudget", () => {
  const item = (id: string, estMinutes: number) => ({ id, estMinutes });

  it("keeps fixed items in order while they fit, skipping ones too big for the remainder", () => {
    const ordered = [
      item("a", 15),
      item("b", 30),
      item("c", 10),
      item("d", 15),
    ];
    // 15 (a) ✓ → 30 (b) 45>30 ✗ → 10 (c) 25 ✓ → 15 (d) 40>30 ✗
    expect(packToBudget(ordered, 30).map((i) => i.item.id)).toEqual(["a", "c"]);
  });

  it("omits items that cannot fit the hard budget", () => {
    const ordered = [item("big", 30), item("med", 20)];
    expect(packToBudget(ordered, 10)).toEqual([]);
  });

  it("returns nothing for an empty candidate list", () => {
    expect(packToBudget([], 60)).toEqual([]);
  });

  it("sizes a divisible item to the budget and never exceeds it (Goal 1)", () => {
    // 0.75 min/puzzle, cap 15. Budget 6 → floor(6/0.75)=8 puzzles = 6 min (≤ budget).
    const ordered = [
      {
        id: "puzzles",
        estMinutes: 0,
        divisible: { perUnitMinutes: 0.75, maxUnits: 15 },
      },
    ];
    const packed = packToBudget(ordered, 6);
    expect(packed[0]!.units).toBe(8);
    expect(packed[0]!.allocatedMinutes).toBe(6);
  });

  it("rounds divisible allocations to the supplied visible granularity without exceeding budget", () => {
    const ordered = [
      {
        id: "puzzles",
        estMinutes: 0,
        divisible: {
          perUnitMinutes: 0.75,
          maxUnits: 15,
          allocationGranularityMinutes: 1,
        },
      },
    ];
    const packed = packToBudget(ordered, 12);
    expect(packed[0]!.units).toBe(15);
    expect(packed[0]!.allocatedMinutes).toBe(12);
  });

  it("caps a divisible item at its unit cap even with budget to spare", () => {
    const ordered = [
      {
        id: "games",
        estMinutes: 0,
        divisible: { perUnitMinutes: 3, maxUnits: 8 },
      },
    ];
    // Budget 60 could fit 20 games, but the cap is 8 → 24 min used.
    const packed = packToBudget(ordered, 60);
    expect(packed[0]!.units).toBe(8);
    expect(packed[0]!.allocatedMinutes).toBe(24);
  });

  it("fills remaining time with a later divisible item after a fixed one (strict ≤ budget)", () => {
    const ordered = [
      item("analyse", 20),
      {
        id: "puzzles",
        estMinutes: 0,
        divisible: { perUnitMinutes: 1, maxUnits: 15 },
      },
    ];
    // 20 (analyse) ✓ → remaining 10 → 10 puzzles. Total 30 = budget (strict).
    const packed = packToBudget(ordered, 30);
    const total = packed.reduce((s, p) => s + p.allocatedMinutes, 0);
    expect(packed.map((p) => p.item.id)).toEqual(["analyse", "puzzles"]);
    expect(packed[1]!.units).toBe(10);
    expect(total).toBeLessThanOrEqual(30);
  });

  describe("limited items", () => {
    const reviews = (id: string, perUnitMinutes: number, maxUnits: number) => ({
      id,
      estMinutes: 0,
      divisible: { perUnitMinutes, maxUnits },
      limited: true,
    });
    const puzzles = {
      id: "puzzles",
      estMinutes: 0,
      divisible: { perUnitMinutes: 1, maxUnits: 15 },
    };
    const minutes = (packed: ReturnType<typeof packToBudget>) =>
      packed.map((p) => p.allocatedMinutes);

    it("share their limit and leave the rest to other work", () => {
      const ordered = [reviews("a", 1, 100), reviews("b", 8, 1), puzzles];
      expect(
        minutes(packToBudget(ordered, 20, { limitedMinutes: 10 })),
      ).toEqual([10, 10]);
    });

    it("always start with one unit, even above the limit", () => {
      const ordered = [reviews("a", 8, 2), puzzles];
      expect(minutes(packToBudget(ordered, 10, { limitedMinutes: 5 }))).toEqual(
        [8, 2],
      );
    });

    it("take back time that nothing else can use", () => {
      const ordered = [reviews("a", 1, 100), puzzles];
      expect(
        minutes(packToBudget(ordered, 40, { limitedMinutes: 10 })),
      ).toEqual([25, 15]);
    });
  });

  describe("block limits", () => {
    const work = (id: string, maxUnits = 100) => ({
      id,
      estMinutes: 0,
      divisible: { perUnitMinutes: 1, maxUnits },
    });
    const sizes = (packed: ReturnType<typeof packToBudget>) =>
      packed.map((p) => p.allocatedMinutes);

    it("stop one block from filling a session that has other work", () => {
      expect(
        sizes(packToBudget([work("a"), work("b")], 20, { maxItemMinutes: 10 })),
      ).toEqual([10, 10]);
      expect(
        sizes(packToBudget([work("a")], 20, { maxItemMinutes: 10 })),
      ).toEqual([20]);
    });

    it("give a leftover to the planned block instead of a tiny new one", () => {
      expect(
        sizes(
          packToBudget([work("a"), work("b"), work("c")], 22, {
            maxItemMinutes: 10,
            minItemMinutes: 5,
          }),
        ),
      ).toEqual([12, 10]);
    });

    it("never go over the budget", () => {
      const items = [
        work("a", 7),
        { id: "fixed", estMinutes: 15 },
        work("b"),
        { ...work("c"), limited: true },
      ];
      for (let budget = 1; budget <= 90; budget += 1) {
        const total = sizes(
          packToBudget(items, budget, {
            limitedMinutes: 10,
            maxItemMinutes: budget / 2,
            minItemMinutes: 5,
          }),
        ).reduce((sum, minutes) => sum + minutes, 0);
        expect(total).toBeLessThanOrEqual(budget);
      }
    });
  });
});

describe("glickoConfidenceInterval", () => {
  it("returns [R − k·RD, R + k·RD]", () => {
    expect(glickoConfidenceInterval(1500, 50, 1.96)).toEqual({
      lower: 1500 - 98,
      upper: 1500 + 98,
    });
  });
});

describe("runningProportion", () => {
  it("is the observed rate with SE = √(p(1−p)/n), 0 trials → 0/0", () => {
    expect(runningProportion(0, 0, 0, 0)).toEqual({
      estimate: 0,
      uncertainty: 0,
      sampleSize: 0,
    });
    const fresh = runningProportion(0, 0, 3, 4);
    expect(fresh.estimate).toBe(0.75);
    expect(fresh.sampleSize).toBe(4);
    expect(fresh.uncertainty).toBeCloseTo(Math.sqrt((0.75 * 0.25) / 4), 6);
  });

  it("folds new outcomes into a prior (running mean)", () => {
    // prior 1.0 over 2 trials + 0 successes of 2 new → 2/4 = 0.5 over 4.
    const folded = runningProportion(1, 2, 0, 2);
    expect(folded.estimate).toBe(0.5);
    expect(folded.sampleSize).toBe(4);
  });
});
