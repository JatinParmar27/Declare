/**
 * Authoritative round scoring for DECLARE.
 *
 * M is the lowest hand total at the table.
 * Players at M score 0.
 * If the declarer is among them, everyone else scores their own hand total.
 * If the declarer is not among them, the declarer scores the sum of every
 * hand total, including their own, and the other non-M players score their
 * own hand total. Those M players cut the declarer.
 */

export interface HandTotal {
  playerId: string;
  total: number;
}

export interface RoundScore {
  playerId: string;
  total: number;
  roundScore: number;
}

export interface ScoreResult {
  scores: RoundScore[];
  lowestTotal: number;
  /** Players at M. They start the next round, breaking ties at random. */
  lowestPlayerIds: string[];
  /** Players at M when the declarer is not among them. */
  cutters: string[];
  declarerIsLowest: boolean;
}

export function scoreRound(declarerId: string, hands: readonly HandTotal[]): ScoreResult {
  if (hands.length === 0) throw new Error("Cannot score a round with no players.");
  if (!hands.some((hand) => hand.playerId === declarerId)) {
    throw new Error("Declarer is missing from the round totals.");
  }

  const lowestTotal = Math.min(...hands.map((hand) => hand.total));
  const lowestPlayerIds = hands.filter((hand) => hand.total === lowestTotal).map((hand) => hand.playerId);
  const declarerIsLowest = lowestPlayerIds.includes(declarerId);
  const combined = hands.reduce((sum, hand) => sum + hand.total, 0);

  const scores = hands.map((hand) => {
    if (hand.total === lowestTotal) return { ...hand, roundScore: 0 };
    if (!declarerIsLowest && hand.playerId === declarerId) {
      return { ...hand, roundScore: combined };
    }
    return { ...hand, roundScore: hand.total };
  });

  return {
    scores,
    lowestTotal,
    lowestPlayerIds,
    cutters: declarerIsLowest ? [] : lowestPlayerIds,
    declarerIsLowest,
  };
}

export function describeScore(
  result: ScoreResult,
  declarerId: string,
  nameOf: (playerId: string) => string,
): string {
  const declarerName = nameOf(declarerId);
  const declarer = result.scores.find((score) => score.playerId === declarerId)!;
  if (result.declarerIsLowest && result.lowestPlayerIds.length === 1) {
    return `${declarerName} declared ${declarer.total} and has the lowest hand. They score 0.`;
  }
  if (result.declarerIsLowest) {
    const tied = result.lowestPlayerIds.filter((id) => id !== declarerId).map(nameOf).join(", ");
    return `${declarerName} declared ${declarer.total} and tied for the lowest hand with ${tied}. Everyone at ${result.lowestTotal} scores 0.`;
  }
  const cutters = result.cutters.map(nameOf).join(", ");
  return `${cutters} cut ${declarerName}. ${declarerName} scores ${declarer.roundScore}, the sum of every hand.`;
}
