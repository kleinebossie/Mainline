import type { Metadata } from "next";

import { TrainItem } from "@/app/train/[itemId]/train-item";

export const metadata: Metadata = { title: "Training" };

export default async function TrainItemPage({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  const { itemId } = await params;
  return <TrainItem key={itemId} programItemId={itemId} />;
}
