import { describe, expect, it, vi } from "vitest";

import { loadMethodology, nextCalibrationItem } from "@/methodology";
import {
  applyCalibrationResponse,
  applyGuestCalibrationResponse,
  getGuestCalibrationState,
} from "@/server/assessment";

describe("calibration response persistence", () => {
  it("rejects a rating that is not the server-selected active target", async () => {
    const cfg = loadMethodology();
    const activeTarget = nextCalibrationItem(
      {
        responses: [],
        startRating: cfg.assessment.calibration.startRating.value,
      },
      cfg,
    ).ratingTarget;
    const upsert = vi.fn();
    const db = {
      assessment: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert,
      },
      chessProfileSnapshot: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      platformConnection: {
        findMany: vi.fn().mockResolvedValue([{ platform: "lichess" }]),
      },
      lichessPuzzle: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      constraintSet: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };

    await expect(
      applyCalibrationResponse(
        db as never,
        "user-1",
        {
          ratingShown: activeTarget + 1,
          correct: true,
        },
        new Date("2026-07-17T12:00:00.000Z"),
      ),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message:
        "That calibration puzzle changed. Reload the calibration before submitting it.",
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("advances a visitor's calibration without storing anything", async () => {
    const db = { lichessPuzzle: { findMany: vi.fn().mockResolvedValue([]) } };
    const start = await getGuestCalibrationState(db as never, {
      responses: [],
      startRating: 1600,
    });
    const target = start.activeTrack!.next.ratingTarget;

    const after = await applyGuestCalibrationResponse(
      db as never,
      { responses: [], startRating: 1600 },
      { ratingShown: target, correct: true, puzzleId: "p1" },
    );

    expect(after.guestResponses).toEqual([
      {
        track: start.activeTrack!.id,
        ratingShown: target,
        correct: true,
        puzzleId: "p1",
      },
    ]);
    expect(after.activeTrack!.responseCount).toBe(1);
    expect(after.activeTrack!.next.ratingTarget).toBeGreaterThan(target);
  });

  it("rejects a visitor's answer to a position that is not the active one", async () => {
    const db = { lichessPuzzle: { findMany: vi.fn().mockResolvedValue([]) } };
    await expect(
      applyGuestCalibrationResponse(
        db as never,
        { responses: [], startRating: null },
        { ratingShown: 1, correct: true },
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
