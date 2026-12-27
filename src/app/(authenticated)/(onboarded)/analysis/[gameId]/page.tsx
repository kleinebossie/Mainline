import type { Metadata } from "next";

import { GameReview } from "@/app/analysis/[gameId]/game-review";

export const metadata: Metadata = { title: "Game review" };

export default async function GameReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ item?: string | string[] }>;
}) {
  const { gameId } = await params;
  const { item } = await searchParams;
  return (
    <GameReview
      gameId={decodeURIComponent(gameId)}
      itemId={typeof item === "string" ? item : null}
    />
  );
}
