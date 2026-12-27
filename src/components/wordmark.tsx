import Link from "next/link";

import { cn } from "@/lib/utils";

export function Wordmark({
  className,
  href = "/today",
}: {
  className?: string;
  href?: string;
}) {
  return (
    <Link
      href={href}
      aria-label="Mainline"
      className={cn(
        "group inline-flex items-center gap-2 rounded-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-paper min-h-10 sm:min-h-0",
        className,
      )}
    >
      <svg
        className="h-6 w-6 shrink-0"
        viewBox="0 0 512 512"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect
          width="512"
          height="512"
          rx="96"
          fill="currentColor"
          fillOpacity="0.08"
        />
        <path
          d="M120 376V136h56l80 132 80-132h56v240h-54V240l-82 120-82-120v136z"
          fill="currentColor"
        />
        <circle cx="392" cy="120" r="28" fill="hsl(var(--evergreen))" />
      </svg>
      <span className="font-serif text-lg font-bold tracking-tight text-ink">
        Mainline
      </span>
    </Link>
  );
}
