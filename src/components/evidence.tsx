// Evidence grades in plain words, with a chess annotation glyph beside them. Color marks
// evidence and nothing else, so a weak claim never looks like an established one (L3).

import { cn } from "@/lib/utils";

export type EvidenceGrade = "A" | "B" | "C" | "D";

export const GRADE_DETAILS: Record<
  EvidenceGrade,
  { glyph: string; label: string; detail: string; cls: string }
> = {
  A: {
    glyph: "!!",
    label: "Strong evidence",
    detail: "Several good studies agree on this.",
    cls: "text-grade-a border-grade-a/40 bg-grade-a/10",
  },
  B: {
    glyph: "!",
    label: "Some evidence",
    detail: "Good studies point this way, but few have repeated it.",
    cls: "text-grade-b border-grade-b/40 bg-grade-b/10",
  },
  C: {
    glyph: "?!",
    label: "Best guess",
    detail: "This makes sense in theory. Nobody has tested it directly.",
    cls: "text-grade-c border-grade-c/40 bg-grade-c/10",
  },
  D: {
    glyph: "??",
    label: "Not supported",
    detail: "Popular advice that the data does not back up.",
    cls: "text-grade-d border-grade-d/40 bg-grade-d/10",
  },
};

export const TIER_NOTE: Record<number, string> = {
  1: "The research is about chess.",
  2: "The research is about learning in general, not chess.",
};

export const CONFIDENCE_NOTE: Record<string, string> = {
  insufficient: "Mainline does not have enough of your results yet.",
  low: "It is based on players at your level, not on your own results yet.",
  medium: "It is partly based on your own results.",
  high: "It is based on your own results.",
};

export function asEvidenceGrade(grade: string): EvidenceGrade {
  return grade === "A" || grade === "B" || grade === "D" ? grade : "C";
}

export function EvidenceChip({
  grade,
  className,
}: {
  grade: string;
  className?: string;
}) {
  const { glyph, label, cls } = GRADE_DETAILS[asEvidenceGrade(grade)];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-medium",
        cls,
        className,
      )}
    >
      {label}
      <span aria-hidden className="font-mono font-bold">
        {glyph}
      </span>
    </span>
  );
}
