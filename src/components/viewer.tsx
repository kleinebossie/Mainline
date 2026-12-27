"use client";

// Whether this page belongs to a signed-in user or a guest. The session cookie is not
// readable in the browser, so the server answers in the layout above the page.

import { createContext, useContext, type ReactNode } from "react";

const ViewerContext = createContext<{ isGuest: boolean } | null>(null);

export function ViewerProvider({
  isGuest,
  children,
}: {
  isGuest: boolean;
  children: ReactNode;
}) {
  return (
    <ViewerContext.Provider value={{ isGuest }}>
      {children}
    </ViewerContext.Provider>
  );
}

export function useViewer() {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error("useViewer needs a ViewerProvider above it.");
  return viewer;
}
