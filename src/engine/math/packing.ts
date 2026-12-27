// Generic time-budget packing (BUILD.md §7.1 step 5: "the only place the Engine 'decides,'
// and it decides only fit/packing — never chess merit"). Pure + deterministic (L2),
// science-free (L1): it knows nothing about what an item is, only its minute cost.
//
// HARD TIME LIMIT (Goal 1): the session is sized to a hard minute budget and never exceeds
// it. Items arrive already ordered by priority (Seam 7). A FIXED item (a whole activity) is
// kept only if it still fits the remaining budget. A DIVISIBLE item (puzzles, games) is
// sized to the remaining time: its unit count = min(its cap, how many units fit) — so a
// faster-to-solve unit naturally yields more of them, and the running total stays ≤ budget.
// The per-unit minutes and caps are supplied by the caller (from config); the packer only
// does the arithmetic.

export interface Divisible {
  /** Minutes per unit (one puzzle / one game) — the cost the budget is divided by. */
  perUnitMinutes: number;
  /** Hard cap on units regardless of budget (the dose / max-games cap). */
  maxUnits: number;
  /** Smallest increment exposed as allotted time. Supplied by methodology/caller. */
  allocationGranularityMinutes?: number;
}

export interface Packable {
  /** Whole-item cost, used when the item is not divisible (a fixed activity). */
  estMinutes: number;
  /** Present when the item's size scales with time (puzzles, games). */
  divisible?: Divisible;
  /** True when the item draws from the shared limit passed to `packToBudget`. */
  limited?: boolean;
}

export interface PackedItem<T> {
  item: T;
  /** Units chosen for a divisible item (puzzles/games); null for a fixed item. */
  units: number | null;
  /** Minutes this item is allotted (its contribution to the budget). */
  allocatedMinutes: number;
}

/** The most units that fit, with the minutes they are allotted. */
function fitUnits(
  { perUnitMinutes, maxUnits, allocationGranularityMinutes = 0 }: Divisible,
  availableMinutes: number,
): { units: number; minutes: number } {
  let fit = { units: 0, minutes: 0 };
  if (perUnitMinutes <= 0 || allocationGranularityMinutes < 0) return fit;
  for (let units = 1; units <= maxUnits; units += 1) {
    const minutes =
      allocationGranularityMinutes > 0
        ? Math.ceil((units * perUnitMinutes) / allocationGranularityMinutes) *
          allocationGranularityMinutes
        : units * perUnitMinutes;
    if (minutes > availableMinutes) break;
    fit = { units, minutes };
  }
  return fit;
}

export interface PackingLimits {
  /** Items marked `limited` share this many minutes. */
  limitedMinutes?: number;
  /** The most one divisible item gets while other items still want time. */
  maxItemMinutes?: number;
  /** Smaller blocks are not worth starting. `limited` items are exempt. */
  minItemMinutes?: number;
}

/**
 * Fill the budget in priority order. The first `limited` item always gets a unit. Time that
 * nothing else can use goes back to the items that were held to a limit.
 */
export function packToBudget<T extends Packable>(
  ordered: readonly T[],
  budgetMinutes: number,
  {
    limitedMinutes = Number.POSITIVE_INFINITY,
    maxItemMinutes = Number.POSITIVE_INFINITY,
    minItemMinutes = 0,
  }: PackingLimits = {},
): PackedItem<T>[] {
  const packed = new Map<T, PackedItem<T>>();
  let remaining = budgetMinutes;
  let limitedRemaining = limitedMinutes;
  let limitedPacked = false;

  const place = (item: T, available: number, maxUnits = Infinity) => {
    if (!item.divisible) {
      if (item.estMinutes > available) return;
      packed.set(item, {
        item,
        units: null,
        allocatedMinutes: item.estMinutes,
      });
      remaining -= item.estMinutes;
      return;
    }
    const { units, minutes } = fitUnits(
      {
        ...item.divisible,
        maxUnits: Math.min(maxUnits, item.divisible.maxUnits),
      },
      available,
    );
    if (units === 0 || (!item.limited && minutes < minItemMinutes)) return;
    remaining -= minutes - (packed.get(item)?.allocatedMinutes ?? 0);
    packed.set(item, { item, units, allocatedMinutes: minutes });
  };

  for (const item of ordered) {
    if (!item.limited) {
      place(
        item,
        item.divisible ? Math.min(remaining, maxItemMinutes) : remaining,
      );
      continue;
    }
    const before = remaining;
    place(item, Math.min(remaining, limitedRemaining));
    if (!packed.has(item) && !limitedPacked) place(item, remaining, 1);
    limitedPacked ||= remaining < before;
    limitedRemaining -= before - remaining;
  }
  const growable = (item: T) => item.divisible && remaining > 0;
  for (const item of ordered) {
    if (!growable(item)) continue;
    // New blocks come last, so the ones already planned get longer first.
    if (packed.has(item)) {
      place(item, remaining + packed.get(item)!.allocatedMinutes);
    }
  }
  for (const item of ordered) {
    if (growable(item) && !packed.has(item)) place(item, remaining);
  }
  return ordered.flatMap((item) => packed.get(item) ?? []);
}
