import type { ReactNode } from "react";
import Link from "next/link";

import { Wordmark } from "@/components/wordmark";
import { buttonVariants } from "@/components/ui/button";
import { REPO_URL } from "@/lib/site";

const quiet =
  "inline-flex min-h-11 items-center rounded-xs px-2 text-sm font-medium text-graphite hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Header and footer of the pages that need no session. They stay static. */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:border focus:border-line focus:bg-paper-raised focus:px-3 focus:py-2 focus:text-xs"
      >
        Skip to content
      </a>
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-wide items-center justify-between gap-3 px-4 sm:px-6">
          <Wordmark href="/" />
          <nav aria-label="Site" className="flex items-center gap-1 sm:gap-3">
            <Link
              href="/training-plan"
              className={`${quiet} hidden sm:inline-flex`}
            >
              Training plans
            </Link>
            <Link href="/about" className={`${quiet} hidden sm:inline-flex`}>
              About
            </Link>
            <Link href="/signin" className={quiet}>
              Sign in
            </Link>
            <Link href="/onboarding" className={buttonVariants({ size: "sm" })}>
              Start training
            </Link>
          </nav>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="flex-1">
        {children}
      </main>
      <footer className="border-t border-line">
        <nav
          aria-label="Footer"
          className="mx-auto flex max-w-wide flex-wrap gap-x-4 px-4 py-4 sm:px-6"
        >
          <Link href="/training-plan" className={quiet}>
            Training plans
          </Link>
          <Link href="/about" className={quiet}>
            About
          </Link>
          <Link href="/about#methodology" className={quiet}>
            Methodology
          </Link>
          <Link href="/about#privacy" className={quiet}>
            Privacy
          </Link>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className={quiet}>
            Source code
          </a>
        </nav>
      </footer>
    </div>
  );
}

/** Structured data for search engines. The content is ours, never user input. */
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}
