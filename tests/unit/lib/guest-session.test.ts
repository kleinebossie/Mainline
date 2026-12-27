import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GUEST_GAMES_STORAGE_KEY } from "@/lib/guest-games";
import {
  clearGuestSession,
  DEFAULT_GUEST_CONSTRAINTS,
  getGuestSession,
  GUEST_STORAGE_KEY,
  guestAttempts,
  guestLinkedRating,
  guestMigrationInput,
  guestPlanInput,
  hasGuestData,
  recordGuestActivityEvent,
  recordGuestAttempt,
  saveGuestBaseline,
  saveGuestConnection,
  saveGuestConstraints,
  saveGuestPlan,
  updateGuestProgramItemStatus,
} from "@/lib/guest-session";
import {
  guestMigrationInputSchema,
  guestPlanInputSchema,
} from "@/lib/guest-training";
import type { GuestBlock, GuestPlan } from "@/server/guest-training";

const NOW = new Date("2026-12-27T12:00:00Z");

const block = (id: string, overrides: Partial<GuestBlock> = {}) =>
  ({
    id,
    activityId: "tactics",
    activityType: "puzzle_theme",
    params: { theme: "fork", count: 5 },
    dueItemRefs: [],
    status: "pending",
    orderIndex: 0,
    ...overrides,
  }) as GuestBlock;

const plan = (...items: GuestBlock[]) =>
  ({
    id: "guest_1",
    createdAt: NOW,
    scheduledDate: new Date("2026-12-27T00:00:00Z"),
    methodologyVersion: "research-1.5.0",
    honesty: { processGoal: "", expectations: "" },
    level: 1500,
    items,
  }) as unknown as GuestPlan;

const lichess = {
  id: "c1",
  platform: "lichess",
  externalUsername: "someone",
  status: "active",
  connectedAt: NOW.toISOString(),
  ratings: { rapid: { rating: 1550, rd: 60 } },
} as const;

describe("guest session", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    store = new Map();
    const localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    };
    vi.stubGlobal("localStorage", localStorage);
    vi.stubGlobal("window", { localStorage });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("starts empty and survives unreadable storage", () => {
    expect(getGuestSession().program).toBeNull();
    expect(hasGuestData()).toBe(false);
    store.set(GUEST_STORAGE_KEY, "{not json");
    expect(hasGuestData()).toBe(false);
  });

  it("reads settings that an older version saved, and drops its unusable plan", () => {
    store.set(
      GUEST_STORAGE_KEY,
      JSON.stringify({
        constraints: { minutesPerDay: 45, goals: ["improve_tactics"] },
        program: { id: "old", items: [] },
        activityEvents: null,
      }),
    );
    const session = getGuestSession();
    expect(session.constraints).toMatchObject({ minutesPerDay: 45, goals: [] });
    expect(session.program).toBeNull();
    expect(session.activityEvents).toEqual([]);
  });

  it("marks the plan as outdated after a change to the settings or the level", () => {
    saveGuestPlan(plan(block("a")));
    expect(getGuestSession().planStale).toBe(false);
    saveGuestConstraints(DEFAULT_GUEST_CONSTRAINTS);
    expect(getGuestSession().planStale).toBe(true);
  });

  it("keeps finished blocks at the top of a new plan", () => {
    saveGuestPlan(plan(block("new")), [block("old", { status: "done" })]);
    expect(
      getGuestSession().program!.items.map((i) => [i.id, i.orderIndex]),
    ).toEqual([
      ["old", 0],
      ["new", 1],
    ]);
  });

  it("returns saved results per block and ignores other events", () => {
    recordGuestAttempt("a", { kind: "puzzle", ref: "p1", correct: true });
    recordGuestAttempt("b", { kind: "endgame", ref: "e1", correct: false });
    recordGuestActivityEvent({ type: "book_session", payload: {} });

    const session = getGuestSession();
    expect(guestAttempts(session)).toHaveLength(2);
    expect(guestAttempts(session, "b")).toEqual([
      { kind: "endgame", ref: "e1", correct: false, at: NOW.getTime() },
    ]);
  });

  it("prefers a calibrated level over the linked rating", () => {
    saveGuestConnection(lichess);
    expect(guestLinkedRating(getGuestSession())).toBe(1550);
    expect(guestPlanInput(getGuestSession()).startRating).toBe(1550);

    saveGuestBaseline({
      tacticalRatingEstimate: 1720,
      uncertainty: 120,
      calibratedAt: NOW.toISOString(),
    });
    expect(guestPlanInput(getGuestSession()).startRating).toBe(1720);
  });

  it("sends only data that the server accepts", () => {
    saveGuestConstraints(DEFAULT_GUEST_CONSTRAINTS);
    saveGuestConnection(lichess);
    saveGuestPlan(plan(block("a"), block("b")));
    recordGuestAttempt("a", { kind: "puzzle", ref: "p1", correct: true });
    updateGuestProgramItemStatus("a", "done");

    const session = getGuestSession();
    expect(
      guestPlanInputSchema.safeParse(guestPlanInput(session)).success,
    ).toBe(true);
    const migration = guestMigrationInput(session);
    expect(guestMigrationInputSchema.safeParse(migration).success).toBe(true);
    expect(migration.closedBlocks).toHaveLength(1);
  });

  it("does not migrate the finished blocks of an earlier day", () => {
    saveGuestPlan(plan(block("a", { status: "done" })));
    vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
    expect(guestMigrationInput(getGuestSession()).closedBlocks).toEqual([]);
  });

  it("clears the training and the saved games", () => {
    saveGuestConstraints(DEFAULT_GUEST_CONSTRAINTS);
    store.set(GUEST_GAMES_STORAGE_KEY, "[]");
    clearGuestSession();
    expect(store.size).toBe(0);
  });
});
