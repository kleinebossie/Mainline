import type { Metadata } from "next";

import { Library } from "@/app/library/library-view";
import { PageShell } from "@/components/app-shell";

export const metadata: Metadata = { title: "Library" };

export default function LibraryPage() {
  return (
    <PageShell
      title="Library"
      width="reading"
      lede="Books for your level. Mark the ones you own, and Mainline plans time to read them."
    >
      <Library />
    </PageShell>
  );
}
