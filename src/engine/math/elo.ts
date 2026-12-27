// Generic logistic rating arithmetic. Every constant comes from the caller's config (L1).

/** Probability that a player at `rating` beats an opponent (or puzzle) at `opponent`. */
export function expectedScore(
  rating: number,
  opponent: number,
  scale: number,
): number {
  return 1 / (1 + 10 ** ((opponent - rating) / scale));
}

/** The rating difference (opponent minus player) that yields `success`. */
export function ratingOffsetForSuccess(success: number, scale: number): number {
  const bounded = Math.min(0.99, Math.max(0.01, success));
  return -scale * Math.log10(bounded / (1 - bounded));
}
