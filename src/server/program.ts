// Program persistence and DTO shaping. Engine and methodology own graded decisions.
// Generation uses an injected clock for reproducibility.

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  bandForRating,
  loadMethodology,
  rationaleFor,
  type MethodologyConfig,
} from "@/methodology";
import { generateProgram, type ProgramItemParams } from "@/engine/generator";
import { systemClock, type Clock } from "@/lib/clock";
import type { RecommendationExposureDraft } from "@/lib/recommendation-exposure";
import { PROGRAM_ITEM_TERMINAL_STATUSES } from "@/lib/tracker";
import { lichessThemeUrl, platformPlayUrl } from "@/integrations/catalog";
import { humanizeTheme } from "@/integrations/puzzles/themes";
import { platformLabel } from "@/lib/format-game";
import {
  getActiveProgram,
  saveProgram,
  type SaveProgramInput,
  type ActiveProgram,
} from "@/db/program";
import { captureOperationalEvent } from "@/server/observability";
import { ensureEndgameDrills } from "@/server/practice";
import { assembleProgramDecisionInput } from "@/server/decision-input";
import { resolveTacticalRating } from "@/server/profile";
import { ensureWeeklyFocus } from "@/server/weekly-focus";
import { programWeeklyFocusSnapshotSchema } from "@/lib/weekly-focus";
import { reconcileAnalysisItems } from "@/server/analysis-reconcile";

type Db = Pick<
  PrismaClient,
  | "user"
  | "assessment"
  | "chessProfileSnapshot"
  | "analysisResult"
  | "constraintSet"
  | "resourceRef"
  | "program"
  | "programItem"
  | "practiceItem"
  | "scheduleState"
  | "activityEvent"
  | "lichessPuzzle"
  | "skillState"
  | "skillStateSnapshot"
  | "trainingPreferenceState"
  | "weeklyFocus"
  | "rewardEvent"
  | "notificationPref"
  | "importedGame"
  | "$transaction"
>;

function comparableParams(raw: unknown): string {
  if (!raw || typeof raw !== "object") return "{}";
  const {
    estMinutes: _estMinutes,
    dueItemRefs: _dueItemRefs,
    count: _count,
    // Difficulty and themes follow results, so they change once a block is completed.
    theme: _theme,
    themes: _themes,
    targetRating: _targetRating,
    successTarget: _successTarget,
    structure: _structure,
    workedExample: _workedExample,
    // The time budget sizes these, so a changed budget must not reopen finished work.
    gameCount: _gameCount,
    budgetMinutes: _budgetMinutes,
    studyMinutes: _studyMinutes,
    fitExplanation: _fitExplanation,
    ...rest
  } = raw as Record<string, unknown>;
  void _estMinutes;
  void _dueItemRefs;
  void _count;
  void _theme;
  void _themes;
  void _targetRating;
  void _successTarget;
  void _structure;
  void _workedExample;
  void _gameCount;
  void _budgetMinutes;
  void _studyMinutes;
  void _fitExplanation;
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([key, nested]) => [key, normalize(nested)]),
      );
    }
    return value;
  };
  return JSON.stringify(normalize(rest));
}

export function preserveUnfinishedActivities<
  T extends {
    activityId: string;
    activityType: string;
    params: ProgramItemParams;
    estMinutes: number;
  },
>(
  generated: readonly T[],
  completed: readonly {
    activityId: string;
    activityType: string;
    params: unknown;
  }[],
): T[] {
  const completedDueRefs = new Set(
    completed.flatMap((item) => {
      const refs = (item.params as { dueItemRefs?: unknown } | null)
        ?.dueItemRefs;
      return Array.isArray(refs)
        ? refs.filter((ref): ref is string => typeof ref === "string")
        : [];
    }),
  );
  const completedCounts = new Map<string, number>();
  for (const item of completed) {
    const key = `${item.activityId}\u0000${item.activityType}\u0000${comparableParams(item.params)}`;
    completedCounts.set(key, (completedCounts.get(key) ?? 0) + 1);
  }
  return generated.flatMap((item) => {
    const dueItemRefs = item.params.dueItemRefs;
    if (dueItemRefs && dueItemRefs.length > 0) {
      const remainingRefs = dueItemRefs.filter(
        (ref) => !completedDueRefs.has(ref),
      );
      if (remainingRefs.length === 0) return [];
      if (remainingRefs.length === dueItemRefs.length) return [item];
      return [
        {
          ...item,
          estMinutes: Math.max(
            1,
            Math.round(
              (item.estMinutes * remainingRefs.length) / dueItemRefs.length,
            ),
          ),
          params: {
            ...item.params,
            dueItemRefs: remainingRefs,
            count: remainingRefs.length,
          },
        },
      ];
    }
    const key = `${item.activityId}\u0000${item.activityType}\u0000${comparableParams(item.params)}`;
    const remaining = completedCounts.get(key) ?? 0;
    if (remaining === 0) return [item];
    completedCounts.set(key, remaining - 1);
    return [];
  });
}

/** Keep the served exposure dose aligned with the final item after replan preservation. */
export function exposureForPersistedItem(item: {
  estMinutes: number;
  exposure: RecommendationExposureDraft;
}): RecommendationExposureDraft {
  return {
    servedRecommendation: {
      ...item.exposure.servedRecommendation,
      allocatedMinutes: item.estMinutes,
    },
    eligibleAlternatives: item.exposure.eligibleAlternatives,
  };
}

export function startOfDayUTC(epoch: number): Date {
  const d = new Date(epoch);
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

const themeRefId = (theme: string): string => `lichess_theme_${theme}`;

async function prepareProgram(
  db: Db,
  userId: string,
  clock: Clock = systemClock,
  preserveCompletedToday = false,
): Promise<SaveProgramInput> {
  const cfg = loadMethodology();

  // Seed due endgames before snapshot assembly so they can enter this session.
  const tacticalRatingSeed = await resolveTacticalRating(db, userId, cfg);
  const bandSeed = bandForRating(tacticalRatingSeed, cfg);
  const endgameRecommended = cfg.activities.some(
    (a) =>
      a.activityType === "endgame_drill" &&
      (a.priorityByBand[bandSeed]?.value ?? 0) > 0,
  );
  if (endgameRecommended) {
    await ensureEndgameDrills(db, userId, bandSeed, cfg, clock);
  }

  const { snapshot, generateInput } = await assembleProgramDecisionInput(
    db,
    userId,
    clock,
    cfg,
  );
  const {
    band,
    tacticalRating,
    libraryBand,
    weaknessSignals,
    dueItems,
    constraints,
    recentSuccessByTrack,
    practiceAttempts,
    hasUnreviewedGames,
  } = generateInput;
  const weeklyFocus = await ensureWeeklyFocus(db, userId, snapshot, cfg);

  const result = generateProgram({
    band,
    tacticalRating,
    libraryBand,
    weaknessSignals,
    focusAreas: weeklyFocus.focusAreas,
    dueItems,
    constraints,
    recentSuccessByTrack,
    practiceAttempts,
    hasUnreviewedGames,
    clock,
    config: cfg,
  });

  // Replanning keeps closed work on the prior program and regenerates only pending work.
  // A second replan must still see blocks closed before the first one, so read every
  // program of the day and not only the active one.
  const completedToday = preserveCompletedToday
    ? await db.programItem.findMany({
        where: {
          program: { userId },
          date: startOfDayUTC(result.generatedAt),
          status: { in: [...PROGRAM_ITEM_TERMINAL_STATUSES] },
        },
        select: { activityId: true, activityType: true, params: true },
      })
    : [];
  const itemsToPersist = preserveUnfinishedActivities(
    result.items,
    completedToday,
  );

  const wantedRefIds = [
    ...new Set(
      itemsToPersist
        .map((it) => it.resourceTheme)
        .filter((t): t is string => t !== null)
        .map(themeRefId),
    ),
  ];
  const seeded =
    wantedRefIds.length > 0
      ? await db.resourceRef.findMany({
          where: { id: { in: wantedRefIds } },
          select: { id: true },
        })
      : [];
  const seededIds = new Set(seeded.map((r) => r.id));

  // Persist the validated snapshot exactly; the schema is strict.
  const generationInput = {
    ...snapshot,
    weeklyFocus: programWeeklyFocusSnapshotSchema.parse(weeklyFocus),
  } as unknown as Prisma.InputJsonValue;

  return {
    userId,
    methodologyVersion: cfg.version,
    generationInput,
    date: startOfDayUTC(result.generatedAt),
    exposedAt: new Date(result.generatedAt),
    items: itemsToPersist.map((it) => ({
      orderIndex: it.orderIndex,
      activityId: it.activityId,
      activityType: it.activityType,
      resourceRefId:
        it.resourceTheme && seededIds.has(themeRefId(it.resourceTheme))
          ? themeRefId(it.resourceTheme)
          : null,
      // Display-only packing input stored with the item parameters.
      params: {
        ...it.params,
        estMinutes: it.estMinutes,
      } as unknown as Prisma.InputJsonValue,
      dimensionsTargeted: it.dimensionsTargeted,
      rationaleKey: it.rationaleKey,
      rationaleText: it.rationaleText,
      evidenceGrade: it.evidenceGrade,
      evidenceTier: it.evidenceTier,
      citationKey: it.citationKey,
      confidence: it.confidence,
      soften: it.soften,
      exposure: exposureForPersistedItem(it),
    })),
  };
}

export async function generateAndSaveProgram(
  db: Db,
  userId: string,
  clock: Clock = systemClock,
  options: {
    preserveCompletedToday?: boolean;
    preventStartedReplacement?: boolean;
    reuseExistingDate?: boolean;
  } = {},
): Promise<{ programId: string; reusedStartedProgram: boolean }> {
  const input = await prepareProgram(
    db,
    userId,
    clock,
    options.preserveCompletedToday ?? false,
  );
  const saved = await saveProgram(db, input, {
    preventStartedReplacement: options.preventStartedReplacement ?? false,
    reuseExistingDate: options.reuseExistingDate ?? false,
  });
  const programId = saved.programId;
  captureOperationalEvent({
    operation: "program_generation",
    status: "success",
    count: saved.reusedStartedProgram ? 0 : input.items.length,
  });
  return { programId, reusedStartedProgram: saved.reusedStartedProgram };
}

export interface TodayItem {
  id: string;
  orderIndex: number;
  label: string;
  activityType: string;
  dimensionLabels: string[];
  estMinutes: number | null;
  params: Omit<ProgramItemParams, "dueItemRefs">;
  /** Display tags only; raw due references remain private. */
  reviewThemes: string[];
  externalUrl: string | null;
  externalLabel: string | null;
  url: string | null;
  delivery: "internal" | "external";
  bookResource: ProgramItemParams["bookResource"] | null;
  rationaleText: string;
  evidenceGrade: string;
  evidenceTier: number;
  citationKey: string;
  citationSource: string | null;
  confidence: string;
  soften: boolean;
  status: string;
}

export interface HonestyEvidence {
  evidenceGrade: string;
  evidenceTier: number;
  citationKey: string;
  citationSource: string | null;
  confidence: string;
  soften: boolean;
  flag?: string;
}

export interface TodayProgram {
  id: string;
  createdAt: Date;
  scheduledDate: Date;
  methodologyVersion: string;
  honesty: {
    expectations: string;
    processGoal: string;
    expectationsEvidence: HonestyEvidence;
    processGoalEvidence: HonestyEvidence;
  };
  items: TodayItem[];
}

export function paramsOf(
  raw: unknown,
): ProgramItemParams & { estMinutes?: number } {
  if (raw && typeof raw === "object") {
    return raw as ProgramItemParams & { estMinutes?: number };
  }
  return { theme: null, track: null };
}

function publicParams(
  params: ProgramItemParams & { estMinutes?: number },
  theme: string | null,
): Omit<ProgramItemParams, "dueItemRefs"> {
  const publicFacing = { ...params };
  delete publicFacing.dueItemRefs;
  return { ...publicFacing, theme };
}

const REVIEW_THEME_DISPLAY_LIMIT = 3;

function rankedReviewThemes(
  puzzleThemes: readonly (readonly string[])[],
  fallbackTheme: string | null,
): string[] {
  const counts = new Map<string, { count: number; firstSeen: number }>();
  let firstSeen = 0;
  for (const themes of puzzleThemes) {
    for (const theme of themes) {
      const existing = counts.get(theme);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(theme, { count: 1, firstSeen });
        firstSeen += 1;
      }
    }
  }
  if (counts.size === 0 && fallbackTheme) {
    counts.set(fallbackTheme, { count: 1, firstSeen: 0 });
  }
  return [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[1].firstSeen - b[1].firstSeen)
    .slice(0, REVIEW_THEME_DISPLAY_LIMIT)
    .map(([theme]) => humanizeTheme(theme));
}

export async function reviewThemesByItemId(
  db: Pick<PrismaClient, "lichessPuzzle">,
  items: readonly Pick<
    ActiveProgram["items"][number],
    "id" | "activityType" | "params"
  >[],
): Promise<Map<string, string[]>> {
  const reviewItems = items.filter(
    (item) => item.activityType === "spaced_review",
  );
  const refs = [
    ...new Set(
      reviewItems.flatMap((item) => {
        const dueItemRefs = paramsOf(item.params).dueItemRefs ?? [];
        return dueItemRefs.filter((ref) => typeof ref === "string");
      }),
    ),
  ];
  const puzzles =
    refs.length > 0
      ? await db.lichessPuzzle.findMany({
          where: { puzzleId: { in: refs } },
          select: { puzzleId: true, themes: true },
        })
      : [];
  const puzzleById = new Map(puzzles.map((p) => [p.puzzleId, p]));

  return new Map(
    reviewItems.map((item) => {
      const params = paramsOf(item.params);
      const dueItemRefs = params.dueItemRefs ?? [];
      const puzzleThemes = dueItemRefs
        .map((ref) => puzzleById.get(ref)?.themes)
        .filter((themes): themes is string[] => Array.isArray(themes));
      return [item.id, rankedReviewThemes(puzzleThemes, params.theme ?? null)];
    }),
  );
}

function internalActivityUrl(
  activityType: string,
  programItemId: string,
): string | null {
  // The guided queue session replaces the dashboard hand-off for today blocks.
  if (activityType === "analyse") {
    return `/analysis/session?item=${encodeURIComponent(programItemId)}`;
  }
  if (
    activityType === "puzzle_theme" ||
    activityType === "spaced_review" ||
    activityType === "blunder_drill" ||
    activityType === "endgame_drill"
  ) {
    return `/train/${programItemId}`;
  }
  return null;
}

export function toTodayItem(
  item: ActiveProgram["items"][number],
  cfg: MethodologyConfig,
  dimLabels: Map<string, string>,
  ledger: Map<string, string>,
  primaryPlatform: string | null,
  reviewThemes: readonly string[] = [],
): TodayItem {
  const params = paramsOf(item.params);
  const def = cfg.activities.find((a) => a.id === item.activityId);
  const theme = params.theme ?? null;
  const isPlayGame =
    item.activityType === "play_game" ||
    item.activityType === "play_games" ||
    item.activityId === "play_games";
  const delivery =
    params.bookResource || item.activityType === "book" || isPlayGame
      ? "external"
      : def?.delivery?.value === "internal"
        ? "internal"
        : "external";
  const externalUrl = isPlayGame
    ? platformPlayUrl(primaryPlatform)
    : (item.resourceRef?.externalUrl ??
      (theme ? lichessThemeUrl(theme) : null));
  const externalLabel = isPlayGame
    ? `Play on ${platformLabel(primaryPlatform)} ↗`
    : externalUrl
      ? "Open on Lichess ↗"
      : null;
  const url =
    delivery === "internal"
      ? internalActivityUrl(item.activityType, item.id)
      : externalUrl;
  return {
    id: item.id,
    orderIndex: item.orderIndex,
    label: params.bookResource
      ? `Study ${params.bookResource.title}`
      : (def?.label ?? item.activityId),
    activityType: item.activityType,
    dimensionLabels: item.dimensionsTargeted.map((d) => dimLabels.get(d) ?? d),
    estMinutes:
      typeof params.estMinutes === "number" ? params.estMinutes : null,
    params: publicParams(params, theme),
    reviewThemes: [...reviewThemes],
    externalUrl,
    externalLabel,
    url,
    delivery,
    bookResource: params.bookResource ?? null,
    rationaleText: item.rationaleText,
    evidenceGrade: item.evidenceGrade,
    evidenceTier: item.evidenceTier,
    citationKey: item.citationKey,
    citationSource: ledger.get(item.citationKey) ?? null,
    confidence: item.confidence,
    soften: item.soften,
    status: item.status,
  };
}

/** What the user may expect and the goal of today, with the evidence for both. */
export function honestyFor(cfg: MethodologyConfig): TodayProgram["honesty"] {
  const read = (key: "expectations" | "process_goal") => {
    const rationale = rationaleFor(key, cfg);
    const evidence: HonestyEvidence = {
      evidenceGrade: rationale.grade,
      evidenceTier: rationale.tier,
      citationKey: rationale.citationKey,
      citationSource:
        cfg.evidenceLedger.find((entry) => entry.key === rationale.citationKey)
          ?.source ?? null,
      confidence: "low",
      soften: rationale.soften,
      flag: rationale.flag,
    };
    return { text: rationale.value, evidence };
  };
  const expectations = read("expectations");
  const processGoal = read("process_goal");
  return {
    expectations: expectations.text,
    processGoal: processGoal.text,
    expectationsEvidence: expectations.evidence,
    processGoalEvidence: processGoal.evidence,
  };
}

export async function getTodayProgram(
  db: Db,
  userId: string,
  methodologyLoader: (version?: string) => MethodologyConfig = loadMethodology,
  clock: Clock = systemClock,
): Promise<TodayProgram | null> {
  const program = await getActiveProgram(db, userId);
  if (!program) return null;
  const cfg = methodologyLoader(program.methodologyVersion);

  const scheduledDate =
    program.items[0]?.date ?? startOfDayUTC(program.createdAt.getTime());

  await reconcileAnalysisItems(
    db,
    userId,
    {
      id: program.id,
      scheduledDate,
      items: program.items,
    },
    cfg,
    clock,
  );

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { primaryPlatform: true },
  });
  const primaryPlatform = user?.primaryPlatform ?? null;

  const dimLabels = new Map(cfg.dimensions.map((d) => [d.id, d.label]));
  const ledger = new Map(cfg.evidenceLedger.map((a) => [a.key, a.source]));
  const reviewThemes = await reviewThemesByItemId(db, program.items);

  return {
    id: program.id,
    createdAt: program.createdAt,
    scheduledDate,
    methodologyVersion: program.methodologyVersion,
    honesty: honestyFor(cfg),
    items: program.items.map((it) =>
      toTodayItem(
        it,
        cfg,
        dimLabels,
        ledger,
        primaryPlatform,
        reviewThemes.get(it.id) ?? [],
      ),
    ),
  };
}
