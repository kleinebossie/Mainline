// A visitor's training data, kept in this browser until they sign in. The server plans the
// sessions (src/server/guest-training.ts); this file only stores and reads.

import {
  constraintsInputSchema,
  EMPTY_CONSTRAINTS,
  type ConstraintsInput,
  ownedRefs,
} from "@/lib/constraints";
import {
  MAX_GUEST_ATTEMPTS,
  MAX_GUEST_FEATURES,
  guestConnectionSchema,
  type GuestAttempt,
  type GuestMigrationInput,
  type GuestPlanInput,
} from "@/lib/guest-training";
import {
  GUEST_GAMES_STORAGE_KEY,
  readGuestGamesCache,
} from "@/lib/guest-games";
import { linkedSeedRating } from "@/lib/rating-snapshot";
import { rawGameFeaturesSchema } from "@/lib/raw-features";
import type { GuestBlock, GuestPlan } from "@/server/guest-training";

export const GUEST_STORAGE_KEY = "mainline_guest_session_data";
const MAX_STORED_EVENTS = 1_000;

export interface GuestBaseline {
  tacticalRatingEstimate: number;
  uncertainty: number;
  calibratedAt?: string;
}

export interface GuestActivityEvent {
  type: string;
  occurredAt: string;
  programItemId?: string;
  payload: Record<string, unknown>;
}

export interface GuestCalibrationResponse {
  track?: string;
  ratingShown: number;
  correct: boolean;
  puzzleId?: string;
}

export interface GuestConnection {
  id: string;
  platform: "lichess" | "chesscom";
  externalUsername: string;
  status: "active" | "revoked";
  connectedAt: string;
  lastSyncedAt?: string | null;
  ratings?: Record<
    string,
    { rating?: number; rd?: number | null; games?: number | null }
  >;
}

/** Dates are ISO strings here, because JSON storage has no date type. */
export type GuestProgram = Omit<GuestPlan, "createdAt" | "scheduledDate"> & {
  createdAt: string;
  scheduledDate: string;
};

export interface GuestSessionData {
  baseline: GuestBaseline | null;
  constraints: ConstraintsInput | null;
  program: GuestProgram | null;
  activityEvents: GuestActivityEvent[];
  calibrationResponses?: GuestCalibrationResponse[];
  connections?: GuestConnection[];
  /** The plan was made before the latest change to the time, formats, or level. */
  planStale?: boolean;
  updatedAt: string;
}

export const DEFAULT_GUEST_CONSTRAINTS: ConstraintsInput = {
  ...EMPTY_CONSTRAINTS,
  formatPrefs: {
    ...EMPTY_CONSTRAINTS.formatPrefs,
    formats: ["rapid", "blitz"],
  },
};

function emptySession(): GuestSessionData {
  return {
    baseline: null,
    constraints: null,
    program: null,
    activityEvents: [],
    updatedAt: new Date().toISOString(),
  };
}

/** Programs saved before the server planned guest sessions had no honesty text or level. */
function isCurrentProgram(program: unknown): program is GuestProgram {
  return (
    typeof program === "object" &&
    program !== null &&
    "honesty" in program &&
    "level" in program
  );
}

/** Older versions stored goals as plain words and left out the session style. */
function readConstraints(stored: unknown): ConstraintsInput | null {
  if (typeof stored !== "object" || stored === null) return null;
  const candidate = { ...EMPTY_CONSTRAINTS, ...stored };
  for (const attempt of [
    candidate,
    { ...candidate, goals: [], ownedResources: [] },
  ]) {
    const parsed = constraintsInputSchema.safeParse(attempt);
    if (parsed.success) return parsed.data;
  }
  return null;
}

export function getGuestSession(): GuestSessionData {
  if (typeof window === "undefined") return emptySession();
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return emptySession();
    const stored = JSON.parse(raw) as GuestSessionData;
    return {
      ...emptySession(),
      ...stored,
      constraints: readConstraints(stored.constraints),
      program: isCurrentProgram(stored.program) ? stored.program : null,
      activityEvents: Array.isArray(stored.activityEvents)
        ? stored.activityEvents
        : [],
    };
  } catch {
    return emptySession();
  }
}

function update(changes: Partial<GuestSessionData>): GuestSessionData {
  const next: GuestSessionData = {
    ...getGuestSession(),
    ...changes,
    updatedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage is full or blocked. The page keeps working with what it holds in memory.
  }
  return next;
}

export function hasGuestData(): boolean {
  const session = getGuestSession();
  return Boolean(
    session.baseline ||
    session.constraints ||
    session.program ||
    session.activityEvents.length ||
    session.connections?.length,
  );
}

export const saveGuestBaseline = (baseline: GuestBaseline) =>
  update({ baseline, planStale: true });

export const saveGuestConstraints = (constraints: ConstraintsInput) =>
  update({ constraints, planStale: true });

export const saveGuestCalibrationResponses = (
  calibrationResponses: GuestCalibrationResponse[],
) => update({ calibrationResponses });

export function saveGuestConnection(
  connection: GuestConnection,
): GuestSessionData {
  const others = (getGuestSession().connections ?? []).filter(
    (existing) => existing.platform !== connection.platform,
  );
  return update({ connections: [...others, connection], planStale: true });
}

export function removeGuestConnection(
  platform: GuestConnection["platform"],
): GuestSessionData {
  return update({
    connections: (getGuestSession().connections ?? []).filter(
      (connection) => connection.platform !== platform,
    ),
  });
}

/** Save a new plan. Blocks already closed today stay at the top of the list. */
export function saveGuestPlan(
  plan: GuestPlan,
  closed: readonly GuestBlock[] = [],
): GuestSessionData {
  return update({
    planStale: false,
    program: {
      ...plan,
      createdAt: plan.createdAt.toISOString(),
      scheduledDate: plan.scheduledDate.toISOString(),
      items: [...closed, ...plan.items].map((item, orderIndex) => ({
        ...item,
        orderIndex,
      })),
    },
  });
}

export function updateGuestProgramItemStatus(
  itemId: string,
  status: "pending" | "done" | "skipped",
): GuestSessionData {
  const { program } = getGuestSession();
  if (!program) return getGuestSession();
  return update({
    program: {
      ...program,
      items: program.items.map((item) =>
        item.id === itemId ? { ...item, status } : item,
      ),
    },
  });
}

export function recordGuestActivityEvent(
  event: Omit<GuestActivityEvent, "occurredAt">,
): GuestSessionData {
  const { activityEvents } = getGuestSession();
  return update({
    activityEvents: [
      ...activityEvents,
      { ...event, occurredAt: new Date().toISOString() },
    ].slice(-MAX_STORED_EVENTS),
  });
}

export function recordGuestAttempt(
  programItemId: string,
  attempt: Omit<GuestAttempt, "at">,
): GuestSessionData {
  return recordGuestActivityEvent({
    type: attempt.kind === "puzzle" ? "puzzle_attempt" : "drill_done",
    programItemId,
    payload: { ...attempt },
  });
}

/** Every saved result the planner can use, newest last. */
export function guestAttempts(
  session: GuestSessionData,
  programItemId?: string,
): GuestAttempt[] {
  return session.activityEvents
    .flatMap((event): GuestAttempt[] => {
      const { kind, ref, correct, solveTimeMs } = event.payload;
      const at = Date.parse(event.occurredAt);
      if (kind !== "puzzle" && kind !== "endgame") return [];
      if (typeof ref !== "string" || typeof correct !== "boolean") return [];
      if (Number.isNaN(at)) return [];
      if (programItemId && event.programItemId !== programItemId) return [];
      return [
        {
          kind,
          ref,
          correct,
          at,
          ...(typeof solveTimeMs === "number" ? { solveTimeMs } : {}),
        },
      ];
    })
    .slice(-MAX_GUEST_ATTEMPTS);
}

export function reviewedGuestGameIds(
  events: readonly GuestActivityEvent[],
): Set<string> {
  return new Set(
    events.flatMap((event) => {
      const gameId = event.payload?.gameId;
      return event.type === "game_analysed" && typeof gameId === "string"
        ? [gameId]
        : [];
    }),
  );
}

/** The best rating in the linked accounts, or null without one. */
export function guestLinkedRating(session: GuestSessionData): number | null {
  const ratings = (platform: GuestConnection["platform"]) =>
    session.connections?.find((c) => c.platform === platform)?.ratings;
  return linkedSeedRating({
    lichessRatings: ratings("lichess"),
    chesscomRatings: ratings("chesscom"),
    primaryFormat: session.constraints?.formatPrefs.formats.at(-1),
  });
}

function guestStartRating(session: GuestSessionData): number | null {
  return session.baseline?.calibratedAt
    ? session.baseline.tacticalRatingEstimate
    : guestLinkedRating(session);
}

/** Everything a new account can take over from this browser. */
export function guestMigrationInput(
  session: GuestSessionData,
): GuestMigrationInput {
  const { program } = session;
  const today = new Date().toISOString().slice(0, 10);
  return {
    constraints: session.constraints,
    calibration: session.baseline?.calibratedAt
      ? { uncertainty: session.baseline.uncertainty }
      : null,
    startRating: guestStartRating(session),
    connections: (session.connections ?? []).flatMap((connection) => {
      const parsed = guestConnectionSchema.safeParse(connection);
      return parsed.success ? [parsed.data] : [];
    }),
    attempts: guestAttempts(session),
    closedBlocks: (program?.scheduledDate.slice(0, 10) === today
      ? program.items
      : []
    ).flatMap((item) =>
      item.status === "done" || item.status === "skipped"
        ? [
            {
              activityId: item.activityId,
              activityType: item.activityType,
              params: item.params,
              dueItemRefs: item.dueItemRefs,
              status: item.status,
            },
          ]
        : [],
    ),
  };
}

/** Everything the server needs to plan today's session for this browser. */
export function guestPlanInput(
  session: GuestSessionData,
  closed: readonly GuestBlock[] = [],
): GuestPlanInput {
  const constraints = session.constraints ?? DEFAULT_GUEST_CONSTRAINTS;
  const games = readGuestGamesCache();
  const reviewed = reviewedGuestGameIds(session.activityEvents);
  return {
    startRating: guestStartRating(session),
    minutesPerDay: constraints.minutesPerDay,
    formats: constraints.formatPrefs.formats,
    ownedRefs: ownedRefs(constraints),
    platform: session.connections?.[0]?.platform ?? null,
    attempts: guestAttempts(session),
    features: games
      .flatMap((game) => {
        const parsed = rawGameFeaturesSchema.safeParse(game.rawFeatures);
        return parsed.success ? [parsed.data] : [];
      })
      .slice(0, MAX_GUEST_FEATURES),
    hasUnreviewedGames: games.some((game) => !reviewed.has(game.id)),
    closedBlocks: closed.map((item) => ({
      activityId: item.activityId,
      activityType: item.activityType,
      params: item.params,
      dueItemRefs: item.dueItemRefs,
    })),
  };
}

export function clearGuestSession(): void {
  try {
    window.localStorage.removeItem(GUEST_STORAGE_KEY);
    window.localStorage.removeItem(GUEST_GAMES_STORAGE_KEY);
  } catch {
    // Storage is blocked, so there was nothing to clear.
  }
}
