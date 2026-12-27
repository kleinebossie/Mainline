import type { Metadata } from "next";

import { Today } from "@/app/today/today";
import { PageShell } from "@/components/app-shell";

export const metadata: Metadata = { title: "Today" };

export default function TodayPage() {
  return (
    <PageShell title="Today" width="reading">
      <Today />
    </PageShell>
  );
}
