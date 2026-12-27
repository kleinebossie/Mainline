// Pure session assembly. Methodology supplies every graded choice; the Engine only
// routes inputs and packs activities into the user's time budget.

import type { Clock } from "@/lib/clock";
import {
  allocationUnitForActivity,
  mapWeaknessToActivities,
  practiceStructure,
  prioritizeDailyMix,
  rationaleFor,
  selectPracticeThemes,
  targetPuzzleRating,
  useWorkedExample,
  type Band,
  type Confidence,
  type DueItem,
  type FocusRationaleSnapshot,
  type Grade,
  type GradedFlag,
  type MethodologyConfig,
  type CandidateBookResource,
  type MixPreferences,
  type PracticeAttempt,
  type PracticeStructureKind,
  type Tier,
  type Track,
  type WeaknessSignal,
} from "@/methodology";
import { packToBudget, type Divisible } from "@/engine/math/packing";
import type {
  RecommendationCandidateSnapshot,
  RecommendationExposureDraft,
} from "@/lib/recommendation-exposure";

export type ProgramBookResource = CandidateBookResource;

export interface ProgramItemParams {
  theme: string | null;
  /** Themes of a pattern block in serving order. Absent before research-1.5.0. */
  themes?: string[];
  track: Track | null;
  targetRating?: number;
  successTarget?: number;
  count?: number;
  structure?: PracticeStructureKind;
  workedExample?: boolean;
  formats?: string[];
  gameCount?: number;
  /** Review-time budget for analyse blocks; the queue reconciles against it. */
  budgetMinutes?: number;
  dueItemRefs?: string[];
  bookResource?: ProgramBookResource;
  studyMinutes?: number;
  fitExplanation?: {
    text: string;
    evidenceGrade: Grade;
    evidenceTier: Tier;
    citationKey: string;
    flag?: GradedFlag;
    soften: boolean;
  };
}

/** One activity with its rationale snapshot preserved across config changes. */
export interface ProgramItemDraft {
  orderIndex: number;
  activityId: string;
  activityType: string;
  label: string;
  resourceTheme: string | null;
  params: ProgramItemParams;
  dimensionsTargeted: string[];
  estMinutes: number;
  rationaleKey: string;
  rationaleText: string;
  evidenceGrade: Grade;
  evidenceTier: Tier;
  citationKey: string;
  confidence: Confidence;
  soften: boolean;
  exposure: RecommendationExposureDraft;
}

export interface GenerateProgramInput {
  band: Band;
  tacticalRating: number;
  libraryBand?: Band;
  weaknessSignals: readonly WeaknessSignal[];
  dueItems: readonly DueItem[];
  focusAreas?: readonly string[];
  constraints: {
    minutesPerDay: number;
    formats?: readonly string[];
    ownedRefs?: readonly string[];
    depthVsBreadth?: MixPreferences["depthVsBreadth"];
    activityFit?: Readonly<Record<string, number>>;
    resourceFit?: Readonly<Record<string, number>>;
  };
  recentSuccessByTrack?: { pattern?: number; calculation?: number };
  /** First attempts at fresh puzzles, oldest first. */
  practiceAttempts?: readonly PracticeAttempt[];
  /** False removes the analyse candidate: no unreviewed scanned games exist to review. */
  hasUnreviewedGames?: boolean;
  clock: Clock;
  config: MethodologyConfig;
}

export interface GenerateProgramResult {
  items: ProgramItemDraft[];
  band: Band;
  generatedAt: number;
}

/** Route due items by renderable activity type. */
function dueItemsForActivity(
  activityType: string,
  dueItems: readonly DueItem[],
): DueItem[] {
  if (activityType === "blunder_drill") {
    return dueItems.filter((d) => d.itemType === "blunder_drill");
  }
  if (activityType === "endgame_drill") {
    return dueItems.filter((d) => d.itemType === "endgame");
  }
  if (activityType === "spaced_review") {
    // Skip legacy item types that the solving surface cannot render.
    return dueItems.filter(
      (d) => d.itemType === "puzzle" || d.itemType === "puzzle_theme",
    );
  }
  return [];
}

/** Use the longest selected format so the game count remains within budget. */
function gameMinutesFor(
  formats: readonly string[],
  cfg: MethodologyConfig,
): number | null {
  const map = cfg.prioritization.volume.minutesPerGameByFormat;
  if (!map) return null;
  const played = formats
    .map((f) => map[f]?.value)
    .filter((v): v is number => v != null);
  if (played.length > 0) return Math.max(...played);
  return map.rapid?.value ?? Object.values(map)[0]?.value ?? null;
}

/** Map a methodology focus rationale onto the persisted params shape, renaming the
 *  graded-evidence fields. Used for every activity branch so the shape stays in sync. */
function packFitExplanation(
  snapshot: FocusRationaleSnapshot,
): NonNullable<ProgramItemParams["fitExplanation"]> {
  const { text, grade, tier, citationKey, flag, soften } = snapshot;
  return {
    text,
    evidenceGrade: grade,
    evidenceTier: tier,
    citationKey,
    ...(flag ? { flag } : {}),
    soften,
  };
}

/** Generate a deterministic, ordered session that fits the time budget. */
export function generateProgram(
  input: GenerateProgramInput,
): GenerateProgramResult {
  const { config: cfg, band, libraryBand } = input;

  const candidates = mapWeaknessToActivities(
    {
      signals: input.weaknessSignals,
      band,
      libraryBand,
      ownedRefs: input.constraints.ownedRefs,
    },
    cfg,
  );
  const focus = new Set(input.focusAreas ?? []);
  const fitEligibleActivityIds = candidates
    .filter((candidate) =>
      candidate.dimensionsTargeted.some((dimension) => focus.has(dimension)),
    )
    .map((candidate) => candidate.activityId);
  const mix = prioritizeDailyMix(
    {
      candidates,
      dueItems: input.dueItems,
      preferences: {
        formats: input.constraints.formats,
        ownedRefs: input.constraints.ownedRefs,
        depthVsBreadth: input.constraints.depthVsBreadth,
        activityFit: input.constraints.activityFit,
        resourceFit: input.constraints.resourceFit,
        fitEligibleActivityIds,
      },
    },
    cfg,
  );

  // The weekly focus and due reviews go first. The rest of the time still has other work,
  // because one activity alone cannot fill a session.
  const goesFirst = (candidate: (typeof mix)[number]) =>
    candidate.dimensionsTargeted.some((dimension) => focus.has(dimension)) ||
    dueItemsForActivity(candidate.activityType, input.dueItems).length > 0;
  const ordered =
    focus.size === 0
      ? mix
      : [
          ...mix.filter(goesFirst),
          ...mix.filter((candidate) => !goesFirst(candidate)),
        ];

  // An analysis block without unreviewed scanned games cannot run, so it is never
  // served (locked product decision 11). The flag arrives as plain input; the
  // generator performs no queries (L2).
  const servable =
    input.hasUnreviewedGames === false
      ? ordered.filter((c) => c.activityType !== "analyse")
      : ordered;

  const MAX_EXPOSURE_CANDIDATES = 100;
  if (servable.length > MAX_EXPOSURE_CANDIDATES) {
    throw new Error(
      `Recommendation exposure has ${servable.length} eligible candidates; maximum complete snapshot is ${MAX_EXPOSURE_CANDIDATES}`,
    );
  }
  const eligibility = servable.map(
    (candidate, rank): RecommendationCandidateSnapshot => {
      const rationale = rationaleFor(candidate.rationaleKey, cfg);
      return {
        activityId: candidate.activityId,
        activityType: candidate.activityType,
        dimensionsTargeted: [...candidate.dimensionsTargeted],
        rank,
        score: candidate.score,
        dueEligible:
          dueItemsForActivity(candidate.activityType, input.dueItems).length >
          0,
        confidence: candidate.drivingSignal?.confidence ?? "low",
        evidenceGrade: rationale.grade,
        evidenceTier: rationale.tier,
        citationKey: rationale.citationKey,
        softened: rationale.soften,
      };
    },
  );

  // Methodology owns unit costs and caps; the packer only performs fit arithmetic.
  const vol = cfg.prioritization.volume;
  const dose = vol.dailyPuzzleDose.value;
  const enriched = servable.map((c) => {
    let divisible: Divisible | undefined;
    if (
      c.activityType === "spaced_review" ||
      c.activityType === "blunder_drill" ||
      c.activityType === "endgame_drill"
    ) {
      // Each due position is one unit, but methodology owns its activity-specific cost.
      const due = dueItemsForActivity(c.activityType, input.dueItems);
      const unit = allocationUnitForActivity(
        { activityType: c.activityType, track: c.track },
        cfg,
      );
      if (unit != null && due.length > 0) {
        const cap =
          c.activityType === "endgame_drill"
            ? vol.maxEndgamesPerSession?.value
            : undefined;
        divisible = {
          ...unit,
          maxUnits: Math.min(due.length, cap ?? due.length),
        };
        return { ...c, divisible, limited: true };
      }
    } else if (c.track) {
      const unit = allocationUnitForActivity(
        { activityType: c.activityType, track: c.track },
        cfg,
      );
      if (unit != null) divisible = { ...unit, maxUnits: dose };
    } else if (c.activityType === "book" && c.bookResource) {
      // Book study is minute-flexible up to its methodology-provided estimate.
      divisible = {
        perUnitMinutes: 1,
        maxUnits: Math.max(1, c.estMinutes),
        allocationGranularityMinutes: vol.allocationGranularityMinutes?.value,
      };
    } else if (c.activityType === "play_game") {
      const per = gameMinutesFor(input.constraints.formats ?? [], cfg);
      const maxGames = vol.maxGamesPerSession?.value;
      if (per != null && maxGames != null) {
        divisible = {
          perUnitMinutes: per,
          maxUnits: maxGames,
          allocationGranularityMinutes: vol.allocationGranularityMinutes?.value,
        };
      }
    }
    return divisible ? { ...c, divisible } : c;
  });

  const { minutesPerDay } = input.constraints;
  const share = (part: { value: number } | undefined) =>
    part && part.value * minutesPerDay;
  const packed = packToBudget(enriched, minutesPerDay, {
    limitedMinutes: share(vol.maxReviewShare),
    maxItemMinutes: share(vol.maxActivityShare),
    minItemMinutes: vol.minBlockMinutes?.value,
  });

  const items = packed.map((p, index): ProgramItemDraft => {
    const candidate = p.item;
    const estMinutes = p.allocatedMinutes;

    let params: ProgramItemParams;
    if (
      candidate.activityType === "spaced_review" ||
      candidate.activityType === "blunder_drill" ||
      candidate.activityType === "endgame_drill"
    ) {
      // Reviews carry only the due positions that fit, with no fresh difficulty target.
      const due = dueItemsForActivity(candidate.activityType, input.dueItems);
      const count = p.units ?? due.length;
      params = {
        theme: candidate.resourceTheme,
        track: candidate.track,
        dueItemRefs: due.slice(0, count).map((d) => d.itemRef),
        count,
        ...(candidate.fitExplanation
          ? { fitExplanation: packFitExplanation(candidate.fitExplanation) }
          : {}),
      };
    } else if (candidate.track) {
      const recentSuccess = input.recentSuccessByTrack?.[candidate.track];
      const target = targetPuzzleRating(
        {
          userRating: input.tacticalRating,
          track: candidate.track,
          band,
          recentSuccess,
        },
        cfg,
      );
      const structure = practiceStructure({ band }, cfg);
      const defaultTheme = cfg.activities.find(
        (activity) => activity.id === candidate.activityId,
      )?.resourceTheme;
      const themes =
        candidate.track === "pattern"
          ? selectPracticeThemes(
              {
                band,
                structure,
                attempts: input.practiceAttempts ?? [],
                requiredTheme:
                  candidate.resourceTheme !== defaultTheme
                    ? candidate.resourceTheme
                    : null,
              },
              cfg,
            )
          : [];
      params = {
        // A mixed block has no single theme, and naming one would give the pattern away.
        theme:
          themes.length > 1 ? "mix" : (themes[0] ?? candidate.resourceTheme),
        ...(themes.length > 0 ? { themes } : {}),
        track: candidate.track,
        targetRating: target.ratingTarget,
        successTarget: target.successTarget,
        // Fall back to the methodology dose when per-puzzle timing is unconfigured.
        count: p.units ?? dose,
        structure,
        workedExample: useWorkedExample({ band }, cfg),
        ...(candidate.fitExplanation
          ? { fitExplanation: packFitExplanation(candidate.fitExplanation) }
          : {}),
      };
    } else {
      const isPlayGame = candidate.activityType === "play_game";
      const formats =
        isPlayGame &&
        input.constraints.formats &&
        input.constraints.formats.length > 0
          ? [...input.constraints.formats]
          : undefined;
      params = {
        theme: candidate.resourceTheme,
        track: null,
        formats,
        ...(isPlayGame && p.units != null ? { gameCount: p.units } : {}),
        ...(candidate.activityType === "analyse"
          ? { budgetMinutes: estMinutes }
          : {}),
        ...(candidate.activityType === "book" && candidate.bookResource
          ? {
              bookResource: candidate.bookResource,
              studyMinutes: estMinutes,
            }
          : {}),
        ...(candidate.fitExplanation
          ? { fitExplanation: packFitExplanation(candidate.fitExplanation) }
          : {}),
      };
    }

    // Confidence comes from the driving signal; a band prior remains explicitly low.
    const r = rationaleFor(candidate.rationaleKey, cfg);
    const served = eligibility.find(
      (eligible) => eligible.activityId === candidate.activityId,
    );
    if (!served) {
      throw new Error(
        `Packed activity ${candidate.activityId} was not eligible`,
      );
    }
    return {
      orderIndex: index,
      activityId: candidate.activityId,
      activityType: candidate.activityType,
      label: candidate.label,
      resourceTheme: params.theme,
      params,
      dimensionsTargeted: candidate.dimensionsTargeted,
      estMinutes,
      rationaleKey: candidate.rationaleKey,
      rationaleText: r.value,
      evidenceGrade: r.grade,
      evidenceTier: r.tier,
      citationKey: r.citationKey,
      confidence: candidate.drivingSignal?.confidence ?? "low",
      soften: r.soften,
      exposure: {
        servedRecommendation: {
          ...served,
          allocatedMinutes: estMinutes,
        },
        eligibleAlternatives: {
          complete: true,
          totalEligibleCount: eligibility.length,
          alternatives: eligibility.filter(
            (eligible) => eligible.activityId !== candidate.activityId,
          ),
        },
      },
    };
  });

  return { items, band, generatedAt: input.clock.now() };
}
