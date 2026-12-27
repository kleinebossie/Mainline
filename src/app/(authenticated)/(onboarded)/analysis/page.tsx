import type { Metadata } from "next";

import { AnalysisDashboard } from "@/app/analysis/analysis-dashboard";
import { PageShell } from "@/components/app-shell";

export const metadata: Metadata = { title: "Analysis" };

export default function AnalysisPage() {
  return (
    <PageShell title="Analysis" width="reading">
      <AnalysisDashboard />
    </PageShell>
  );
}
