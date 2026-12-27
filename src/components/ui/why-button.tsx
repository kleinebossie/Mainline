"use client";

import type { ReactNode } from "react";
import { HelpCircle } from "lucide-react";

import {
  asEvidenceGrade,
  CONFIDENCE_NOTE,
  EvidenceChip,
  GRADE_DETAILS,
  TIER_NOTE,
} from "@/components/evidence";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

export interface Rationale {
  title?: string;
  rationaleText: string;
  evidenceGrade: string;
  evidenceTier: number;
  citationKey: string;
  citationSource?: string | null;
  /** How much of the user's own data backs this call. */
  confidence?: string;
  soften?: boolean;
  flag?: string;
}

interface WhySheetProps {
  title: string;
  items: readonly Rationale[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
}

/** The one place that explains a recommendation: the reason first, then the evidence. */
export function WhySheet({
  title,
  items,
  open,
  onOpenChange,
  trigger,
}: WhySheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className="sr-only">
            The reason and the evidence behind it
          </SheetDescription>
        </SheetHeader>
        <div className="divide-y divide-line">
          {items.map((item, index) => (
            <WhyItem
              key={`${item.citationKey}-${index}`}
              item={item}
              titled={items.length > 1}
            />
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function WhyItem({ item, titled }: { item: Rationale; titled: boolean }) {
  const grade = GRADE_DETAILS[asEvidenceGrade(item.evidenceGrade)];
  const confidence = item.confidence && CONFIDENCE_NOTE[item.confidence];
  return (
    <section className="flex flex-col gap-3 py-5">
      {titled && item.title && (
        <h3 className="font-sans text-sm font-semibold text-ink">
          {item.title}
        </h3>
      )}
      <p className="leading-relaxed text-ink">{item.rationaleText}</p>
      <EvidenceChip grade={item.evidenceGrade} className="self-start" />
      <p className="text-sm leading-relaxed text-graphite">
        {grade.detail} {TIER_NOTE[item.evidenceTier]}
        {item.soften &&
          " Treat this as a starting point, not a proven prescription."}
      </p>
      {confidence && (
        <p className="text-sm leading-relaxed text-graphite">{confidence}</p>
      )}
      <p className="text-sm text-graphite">
        Source: {item.citationSource ?? item.citationKey}
      </p>
    </section>
  );
}

export function WhyButton({
  title,
  items,
  label = "Why this?",
  className,
}: {
  title: string;
  items: readonly Rationale[];
  label?: string;
  className?: string;
}) {
  return (
    <WhySheet
      title={title}
      items={items}
      trigger={
        <button
          type="button"
          className={cn(
            "inline-flex min-h-11 items-center gap-1.5 rounded-sm px-2 text-sm text-graphite transition-colors hover:bg-ink/[0.04] hover:text-ink sm:min-h-9",
            className,
          )}
        >
          <HelpCircle className="h-4 w-4 shrink-0 text-evergreen" aria-hidden />
          {label}
        </button>
      }
    />
  );
}
