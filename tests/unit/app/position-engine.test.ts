import { describe, expect, it } from "vitest";

import {
  cpAfter,
  findInGame,
  isGoodEnough,
  readPosition,
} from "@/app/analysis/[gameId]/position-engine";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const line = (scoreCp: number, mate: number | null, pv: string[] = []) =>
  ({ scoreCp, mate, pv }) as Parameters<typeof cpAfter>[0] & object;

describe("position engine", () => {
  it("scores a move for the side that played it", () => {
    expect(cpAfter(line(80, null))).toBe(-80);
    // The opponent is checkmated, or gets mated later.
    expect(cpAfter(line(0, 0))).toBeGreaterThan(10_000);
    expect(cpAfter(line(0, -2))).toBeGreaterThan(10_000);
    // The opponent has a mate.
    expect(cpAfter(line(0, 3))).toBeLessThan(-10_000);
  });

  it("names the engine moves and keeps the best one first", async () => {
    const run = (async (task: (engine: unknown) => unknown) =>
      task({
        analyzeLines: async () => [
          line(30, null, ["e2e4", "e7e5"]),
          line(10, null, ["g1f3"]),
          line(0, null, []),
        ],
      })) as unknown as Parameters<typeof readPosition>[0];
    const { best, topMoves } = await readPosition(run, START);
    expect(best.san).toBe("e4");
    expect(topMoves.map((move) => move.san)).toEqual(["e4", "Nf3"]);
  });

  it("finds the played move and the one before it", () => {
    const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
    const found = findInGame("1. e4 e5 2. Nf3 Nc6", fen);
    expect(found.played?.san).toBe("Nf3");
    expect(found.previous).toEqual(["e7", "e5"]);
    expect(findInGame("not a game", fen)).toEqual({
      played: null,
      previous: null,
    });
  });

  it("accepts a slower win, and uses centipawns only without a winning-chance limit", () => {
    const move = (cp: number, chances: number) => ({
      san: "",
      uci: "",
      cp,
      chances,
    });
    const best = move(1000, 0.98);
    const slower = move(600, 0.9);
    const limits = { maxAcceptableWinProbDrop: 0.1, maxAcceptableCpLoss: 100 };
    expect(isGoodEnough(slower, best, limits)).toBe(true);
    expect(
      isGoodEnough(slower, best, { ...limits, maxAcceptableWinProbDrop: 0 }),
    ).toBe(false);
  });
});
