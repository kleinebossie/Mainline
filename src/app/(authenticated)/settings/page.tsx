import type { Metadata } from "next";

import { OperationsPanel } from "@/app/settings/operations-panel";
import { Section } from "@/app/settings/section";
import { Settings } from "@/app/settings/settings";
import { PageShell } from "@/components/app-shell";
import { prisma } from "@/db/client";
import { getSession } from "@/server/session";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const session = await getSession();
  const account = session?.user?.id
    ? await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { role: true },
      })
    : null;
  return (
    <PageShell title="Settings" width="reading">
      <Settings />
      {account?.role === "admin" && (
        <div className="mt-14">
          <Section id="admin" title="Operations">
            <OperationsPanel />
          </Section>
        </div>
      )}
    </PageShell>
  );
}
