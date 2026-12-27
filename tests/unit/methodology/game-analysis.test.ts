import { describe, expect, it } from "vitest";
import { loadMethodology } from "@/methodology/loader";
import { gameAnalysisProtocol } from "@/methodology/index";
import { fixedClock } from "@/lib/clock";

const cfg = loadMethodology("stub-0.1.0");
const PLAYED_AT = new Date(0);
const LONG_PGN =
  "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5 6. Bb5+ c6 7. dxc6 bxc6";
const GAME_BASE = { pgn: LONG_PGN, playedAt: PLAYED_AT, color: "w" } as const;

describe("gameAnalysisProtocol", () => {
  it("asks for the user's costly moves and sets the tolerance", () => {
    const game = {
      ...GAME_BASE,
      id: "game1",
      result: "win",
      rawFeatures: {
        acplOverall: 40,
        acplByPhase: { opening: 10, middlegame: 50, endgame: 0 },
        phaseBoundaries: { openingEndsPly: 10, endgameStartsPly: 20 },
        moveEvals: [
          { ply: 1, cpBefore: 30, cpAfter: 30, cpLoss: 0 },
          // user ply 3, made a blunder (cpLoss = 350)
          { ply: 3, cpBefore: 30, cpAfter: -320, cpLoss: 350 },
        ],
        blunders: [
          {
            ply: 3,
            fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
            cpLoss: 350,
          },
        ],
        errorCounts: {
          inaccuracies: 0,
          mistakes: 0,
          blunders: 1,
          grossBlunders: 1,
        },
      },
    };

    const session = gameAnalysisProtocol(game, "u800", cfg);
    expect(session.criticalMoments.length).toBe(1);
    expect(session.criticalMoments[0]!.ply).toBe(3);
    expect(session.criticalMoments[0]!.cpLoss).toBe(350);
    expect(session.criticalMoments[0]!.fen).toBe(
      "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
    );
    // u800 RPL threshold is 300cp and guessAcceptanceCpLossRatio is 0.5 → min(350*0.5, 300) = 175.
    expect(session.criticalMoments[0]!.maxAcceptableCpLoss).toBe(175);
  });

  it("returns critical moments in chronological (ply) order even when selected by severity", () => {
    // Severity selects both moments, but the player must receive them in game order.
    const game = {
      ...GAME_BASE,
      id: "game2",
      result: "loss",
      rawFeatures: {
        acplOverall: 60,
        acplByPhase: { opening: 10, middlegame: 80, endgame: 0 },
        phaseBoundaries: { openingEndsPly: 10, endgameStartsPly: 20 },
        moveEvals: [
          { ply: 1, cpBefore: 30, cpAfter: 30, cpLoss: 0 },
          { ply: 3, cpBefore: 30, cpAfter: -180, cpLoss: 210 },
          { ply: 7, cpBefore: -100, cpAfter: -600, cpLoss: 500 },
        ],
        blunders: [
          { ply: 3, fen: "fen-ply3", cpLoss: 210 },
          { ply: 7, fen: "fen-ply7", cpLoss: 500 },
        ],
        errorCounts: {
          inaccuracies: 0,
          mistakes: 0,
          blunders: 2,
          grossBlunders: 1,
        },
      },
    };

    const session = gameAnalysisProtocol(game, "b800_1200", cfg);
    expect(session.criticalMoments.map((m) => m.ply)).toEqual([3, 7]);
  });

  it("reconstructs the FEN for a mistake (not in blunders array) by replaying the PGN", () => {
    const game = {
      ...GAME_BASE,
      id: "game-mistake",
      pgn: "1. e4 e5 2. Nf3 Nc6",
      result: "loss",
      rawFeatures: {
        acplOverall: 30,
        acplByPhase: { opening: 30, middlegame: 0, endgame: 0 },
        phaseBoundaries: { openingEndsPly: 10, endgameStartsPly: 20 },
        moveEvals: [
          { ply: 1, cpBefore: 35, cpAfter: 35, cpLoss: 0 },
          { ply: 2, cpBefore: -35, cpAfter: -35, cpLoss: 0 },
          { ply: 3, cpBefore: 35, cpAfter: -165, cpLoss: 200 }, // White's mistake on move 2 (ply 3)
          { ply: 4, cpBefore: 165, cpAfter: 165, cpLoss: 0 },
        ],
        blunders: [], // No blunders over 300cp
        errorCounts: {
          inaccuracies: 0,
          mistakes: 1,
          blunders: 0,
          grossBlunders: 0,
        },
      },
    };

    // For b800_1200 band, threshold is 100cp, so ply 3 (200cp loss) is critical.
    const session = gameAnalysisProtocol(game, "b800_1200", cfg);
    expect(session.criticalMoments.length).toBe(1);
    expect(session.criticalMoments[0]!.ply).toBe(3);
    expect(session.criticalMoments[0]!.cpLoss).toBe(200);
    // The FEN before ply 3 (White's move 2: 2. Nf3) is the position after 1... e5
    expect(session.criticalMoments[0]!.fen).toBe(
      "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    );
  });

  it("does NOT flag a missed mate that stays winning as a critical moment (low band)", () => {
    // Ply 3 changes the likely result. Ply 5 misses mate but remains clearly winning,
    // so the low-band protocol should not surface it as another critical moment.
    const game = {
      ...GAME_BASE,
      id: "game3",
      result: "win",
      rawFeatures: {
        acplOverall: 40,
        acplByPhase: { opening: 10, middlegame: 50, endgame: 0 },
        phaseBoundaries: { openingEndsPly: 10, endgameStartsPly: 20 },
        moveEvals: [
          { ply: 1, cpBefore: 30, cpAfter: 30, cpLoss: 0, winProbDrop: 0 },
          // Real swing with a large win-probability drop.
          {
            ply: 3,
            cpBefore: 30,
            cpAfter: -320,
            cpLoss: 350,
            winProbDrop: 0.29,
          },
          // Missed mate with little change in win probability.
          {
            ply: 5,
            cpBefore: 1000,
            cpAfter: 600,
            cpLoss: 400,
            winProbDrop: 0.07,
          },
        ],
        blunders: [{ ply: 3, fen: "fen-ply3", cpLoss: 350 }],
        errorCounts: {
          inaccuracies: 0,
          mistakes: 0,
          blunders: 1,
          grossBlunders: 1,
        },
      },
    };

    const session = gameAnalysisProtocol(game, "b800_1200", cfg);
    expect(session.criticalMoments.map((m) => m.ply)).toEqual([3]);
    // The graded, band-dependent win-probability tolerance rides along for client grading.
    expect(session.criticalMoments[0]!.maxAcceptableWinProbDrop).toBe(0.13);
  });
});
