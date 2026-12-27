import type { Metadata } from "next";

import { ProgressDashboard } from "@/app/progress/progress-dashboard";
import { PageShell } from "@/components/app-shell";

export const metadata: Metadata = { title: "Progress" };

export default function ProgressPage() {
  return (
    <PageShell title="Progress" width="reading">
      <ProgressDashboard />
    </PageShell>
  );
}
