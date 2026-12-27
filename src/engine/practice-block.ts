// Pure ordering of the themes inside one puzzle block. Methodology chooses the themes and
// the structure; this module only lays them out.

import type { PracticeStructureKind } from "@/methodology";

/** One theme per puzzle slot: grouped by theme, or round-robin when interleaved. */
export function planThemeSlots(
  themes: readonly string[],
  count: number,
  structure: PracticeStructureKind,
): string[] {
  if (themes.length === 0 || count <= 0) return [];
  const roundRobin = Array.from(
    { length: count },
    (_, index) => themes[index % themes.length]!,
  );
  if (structure === "interleaved") return roundRobin;
  return themes.flatMap((theme) =>
    roundRobin.filter((slotTheme) => slotTheme === theme),
  );
}
