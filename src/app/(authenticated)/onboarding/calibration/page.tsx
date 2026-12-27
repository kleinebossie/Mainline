import type { Metadata } from "next";

import { LevelCheck } from "@/app/onboarding/level-check";

export const metadata: Metadata = { title: "Level check" };

export default function LevelCheckPage() {
  return <LevelCheck />;
}
