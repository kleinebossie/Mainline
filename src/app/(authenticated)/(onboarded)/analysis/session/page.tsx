import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ReviewQueue } from "@/app/analysis/review-queue";

export const metadata: Metadata = { title: "Game review" };

export default async function ReviewQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string | string[] }>;
}) {
  const { item } = await searchParams;
  if (typeof item !== "string") redirect("/analysis");
  return <ReviewQueue itemId={item} />;
}
