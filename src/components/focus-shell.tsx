import type { ReactNode } from "react";
import Link from "next/link";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

/** Training and setup fill the screen: no navigation, one way out, and one task. */
export function FocusShell({
  title,
  aside,
  exitHref = "/today",
  exitLabel = "Leave training",
  children,
}: {
  title: ReactNode;
  /** Progress and other quiet controls at the right of the header. */
  aside?: ReactNode;
  /** Null when there is nowhere else to go. */
  exitHref?: string | null;
  exitLabel?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-[54px] shrink-0 items-center justify-between gap-3 border-b border-line px-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-1">
          {exitHref && (
            <Link
              href={exitHref}
              aria-label={exitLabel}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-graphite transition-colors hover:bg-ink/[0.05] hover:text-ink"
            >
              <X className="h-5 w-5" aria-hidden />
            </Link>
          )}
          <p
            className={cn(
              "truncate text-sm font-semibold text-ink",
              !exitHref && "pl-3",
            )}
          >
            {title}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 pr-2">{aside}</div>
      </header>
      <main className="mx-auto flex w-full max-w-wide flex-1 flex-col p-4 lg:justify-center lg:p-6">
        {children}
      </main>
    </div>
  );
}
