import { describe, expect, it } from "vitest";

import { selectBlockPuzzles } from "@/server/puzzle-block";

interface Row {
  puzzleId: string;
  rating: number;
  themes: string[];
  popularity: number;
}

function fakeDb(rows: Row[]) {
  return {
    lichessPuzzle: {
      findMany: async ({
        where,
        take,
      }: {
        where: {
          rating: { gte: number; lte: number };
          themes?: { has?: string };
          puzzleId?: { notIn: string[] };
        };
        take: number;
      }) =>
        rows
          .filter(
            (row) =>
              row.rating >= where.rating.gte &&
              row.rating <= where.rating.lte &&
              (!where.themes?.has || row.themes.includes(where.themes.has)) &&
              !where.puzzleId?.notIn.includes(row.puzzleId),
          )
          .slice(0, take),
    },
  } as never;
}

const row = (puzzleId: string, theme: string, rating = 1200): Row => ({
  puzzleId,
  rating,
  themes: [theme],
  popularity: 90,
});

describe("selectBlockPuzzles", () => {
  const catalog = [
    row("f1", "fork"),
    row("f2", "fork"),
    row("p1", "pin"),
    row("p2", "pin"),
    row("far", "skewer", 1700),
    row("other", "sacrifice"),
  ];
  const spec = {
    theme: "mix",
    targetRating: 1200,
    excludePuzzleIds: [],
  };

  it("follows the block structure", async () => {
    const ids = async (structure: "clustered" | "interleaved") =>
      (
        await selectBlockPuzzles(fakeDb(catalog), {
          ...spec,
          themes: ["fork", "pin"],
          structure,
          count: 4,
        })
      ).map((puzzle) => puzzle.puzzleId);
    expect(await ids("clustered")).toEqual(["f1", "f2", "p1", "p2"]);
    expect(await ids("interleaved")).toEqual(["f1", "p1", "f2", "p2"]);
  });

  it("widens the rating search, then fills from any theme without repeats", async () => {
    const puzzles = await selectBlockPuzzles(fakeDb(catalog), {
      ...spec,
      themes: ["skewer"],
      structure: "blocked",
      count: 3,
      excludePuzzleIds: ["f1"],
    });
    const ids = puzzles.map((puzzle) => puzzle.puzzleId);
    expect(ids[0]).toBe("far");
    expect(new Set(ids).size).toBe(3);
    expect(ids).not.toContain("f1");
  });
});
