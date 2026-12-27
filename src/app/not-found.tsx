import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl items-center px-5 py-12 sm:px-8">
      <section aria-labelledby="not-found-title" className="w-full">
        <h1
          id="not-found-title"
          className="font-serif text-4xl font-semibold leading-tight sm:text-5xl"
        >
          This page does not exist
        </h1>
        <p className="mt-4 max-w-xl font-serif text-base leading-relaxed text-graphite sm:text-lg">
          The link may be old, or the page may have moved.
        </p>
        <Link href="/" className={cn(buttonVariants(), "mt-7")}>
          Go to the start page
        </Link>
      </section>
    </main>
  );
}
