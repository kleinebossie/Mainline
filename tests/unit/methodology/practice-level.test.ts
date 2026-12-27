import { describe, expect, it } from "vitest";

import {
  loadMethodology,
  practiceRating,
  practiceRatingHistory,
  selectPracticeThemes,
  targetPuzzleRating,
  type PracticeAttempt,
} from "@/methodology";
import { expectedScore } from "@/engine/math/elo";
import { planThemeSlots } from "@/engine/practice-block";

const cfg = loadMethodology("research-1.5.0");
const attempt = (
  correct: boolean,
  puzzleRating = 1200,
  themes: string[] = ["fork"],
): PracticeAttempt => ({ correct, puzzleRating, themes });

describe("practice level (research-1.5.0)", () => {
  it("stays at the starting estimate without attempts and in older releases", () => {
    expect(practiceRating({ startRating: 1200, attempts: [] }, cfg)).toBe(1200);
    expect(
      practiceRating(
        { startRating: 1200, attempts: [attempt(false)] },
        loadMethodology("research-1.4.0"),
      ),
    ).toBe(1200);
  });

  it("moves with results and by less once the level is established", () => {
    const history = practiceRatingHistory(
      {
        startRating: 1200,
        attempts: Array.from({ length: 31 }, () => attempt(true)),
      },
      cfg,
    );
    expect(history).toHaveLength(32);
    expect(history[1]! - history[0]!).toBeCloseTo(20);
    expect(history[31]! - history[30]!).toBeLessThan(5);
    expect(
      practiceRating({ startRating: 1200, attempts: [attempt(false)] }, cfg),
    ).toBe(1180);
  });

  it("finds a player's real strength from a wrong starting estimate", () => {
    // A deterministic player of strength 1500 answers puzzles served at the target.
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const attempts: PracticeAttempt[] = [];
    for (let i = 0; i < 200; i += 1) {
      const level = practiceRating({ startRating: 900, attempts }, cfg);
      const { ratingTarget } = targetPuzzleRating(
        { userRating: level, track: "pattern", band: "b1200_1600" },
        cfg,
      );
      attempts.push(
        attempt(
          random() < expectedScore(1500, ratingTarget, 400),
          ratingTarget,
        ),
      );
    }
    const level = practiceRating({ startRating: 900, attempts }, cfg);
    expect(Math.abs(level - 1500)).toBeLessThan(150);
  });

  it("serves puzzles whose expected success equals the target", () => {
    for (const [track, band] of [
      ["pattern", "u800"],
      ["pattern", "b1200_1600"],
      ["calculation", "b1600_2000"],
    ] as const) {
      const target = targetPuzzleRating({ userRating: 1500, track, band }, cfg);
      expect(expectedScore(1500, target.ratingTarget, 400)).toBeCloseTo(
        target.successTarget,
        2,
      );
    }
  });
});

describe("theme rotation (research-1.5.0)", () => {
  const select = (
    attempts: PracticeAttempt[],
    structure: "blocked" | "clustered" | "interleaved" = "clustered",
    requiredTheme: string | null = null,
  ) =>
    selectPracticeThemes(
      { band: "b800_1200", structure, attempts, requiredTheme },
      cfg,
    );

  it("sizes the block by practice structure", () => {
    expect(select([], "blocked")).toEqual(["fork"]);
    expect(select([], "clustered")).toHaveLength(3);
    expect(select([], "interleaved")).toHaveLength(5);
  });

  it("moves on from a solved theme and returns to a missed one", () => {
    const solved = [attempt(true), attempt(true), attempt(true)];
    expect(select(solved)).not.toContain("fork");
    const missed = [
      ...Array.from({ length: 6 }, () => attempt(false)),
      ...["hangingPiece", "mateIn2", "pin", "backRankMate", "skewer"].flatMap(
        (theme) =>
          Array.from({ length: 6 }, () => attempt(true, 1200, [theme])),
      ),
    ];
    expect(select(missed)[0]).toBe("fork");
  });

  it("puts the theme of a measured weakness first", () => {
    expect(select([], "clustered", "trappedPiece")[0]).toBe("trappedPiece");
  });

  it("groups clustered themes and alternates interleaved ones", () => {
    expect(planThemeSlots(["a", "b"], 5, "clustered")).toEqual([
      "a",
      "a",
      "a",
      "b",
      "b",
    ]);
    expect(planThemeSlots(["a", "b"], 5, "interleaved")).toEqual([
      "a",
      "b",
      "a",
      "b",
      "a",
    ]);
    expect(planThemeSlots([], 5, "blocked")).toEqual([]);
  });

  it("only uses themes that Lichess publishes", async () => {
    const { LICHESS_PUZZLE_THEMES } =
      await import("@/integrations/puzzles/themes");
    const known = new Set<string>(LICHESS_PUZZLE_THEMES);
    for (const pool of Object.values(
      cfg.difficulty.themeRotation!.poolByBand,
    )) {
      for (const theme of pool.value) expect(known).toContain(theme);
    }
  });
});
