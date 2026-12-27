import type { ReactNode } from "react";

import { GuestMigrationSync } from "@/components/guest-migration-sync";
import { ViewerProvider } from "@/components/viewer";
import { TRPCReactProvider } from "@/lib/trpc/react";
import { getSession } from "@/server/session";

/** Shared by accounts and guests. Nothing below this layout needs to guess which it is. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  const isGuest = !session?.user;
  return (
    <TRPCReactProvider>
      <ViewerProvider isGuest={isGuest}>
        {!isGuest && <GuestMigrationSync />}
        {children}
      </ViewerProvider>
    </TRPCReactProvider>
  );
}
