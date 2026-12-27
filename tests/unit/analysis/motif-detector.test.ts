import { describe, expect, it } from "vitest";

import { detectTacticalMotif } from "@/analysis/motif-detector";

describe("detectTacticalMotif", () => {
  it.each([
    [
      "back-rank mate",
      "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1",
      "d1d8",
      "backRankMate",
    ],
    [
      "a mate elsewhere",
      "6k1/5ppp/6N1/8/8/7Q/8/6K1 w - - 0 1",
      "h3h7",
      "other",
    ],
    [
      "a free piece",
      "r1bqkb1r/pppp1ppp/2n5/4p3/4n3/2NP1N2/PPP1BPPP/R1BQK2R w KQkq - 0 6",
      "d3e4",
      "hangingPiece",
    ],
    [
      "a queen won by a rook",
      "3r2k1/3p1ppp/8/3q4/8/8/5PPP/3R2K1 w - - 0 1",
      "d1d5",
      "hangingPiece",
    ],
    [
      "a knight fork",
      "r3k2r/pppb1ppp/8/3N4/8/8/PPP2PPP/R1B1K2R w KQkq - 0 1",
      "d5c7",
      "fork",
    ],
    [
      "a skewer through the king",
      "4q3/8/8/8/4k3/8/8/R5K1 w - - 0 1",
      "a1e1",
      "skewer",
    ],
    [
      "a pin against the king",
      "4k3/8/8/4n3/8/8/8/R5K1 w - - 0 1",
      "a1e1",
      "pin",
    ],
    [
      "a developing move",
      "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
      "f1c4",
      "other",
    ],
    [
      "a check with an open king",
      "4k3/8/8/8/8/8/8/Q5K1 w - - 0 1",
      "a1a8",
      "other",
    ],
    ["an illegal move", "4k3/8/8/8/8/8/8/Q5K1 w - - 0 1", "a1b3", "other"],
  ])("names %s", (_name, fen, move, motif) => {
    expect(detectTacticalMotif(fen, move)).toBe(motif);
  });
});
