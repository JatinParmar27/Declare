export const SUITS = ["clubs", "diamonds", "hearts", "spades"] as const;
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;

export type Suit = (typeof SUITS)[number];
export type Rank = (typeof RANKS)[number] | "JOKER";

export interface Card {
  id: string;
  rank: Rank;
  suit: Suit | null;
  points: number;
}

const SUIT_MARK: Record<Suit, string> = {
  clubs: "♣",
  diamonds: "♦",
  hearts: "♥",
  spades: "♠",
};

export function pointsFor(rank: Rank): number {
  if (rank === "JOKER") return 0;
  if (rank === "A") return 1;
  if (rank === "J" || rank === "Q" || rank === "K") return 10;
  return Number(rank);
}

export function handTotal(cards: readonly Card[]): number {
  return cards.reduce((sum, card) => sum + card.points, 0);
}

export function isJoker(card: Card): boolean {
  return card.rank === "JOKER";
}

/** Two standard 52-card decks plus six jokers. 110 cards. */
export function createDeck(): Card[] {
  const cards: Card[] = [];
  for (let copy = 0; copy < 2; copy++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({
          id: `${rank}-${suit}-${copy}`,
          rank,
          suit,
          points: pointsFor(rank),
        });
      }
    }
  }
  for (let i = 0; i < 6; i++) {
    cards.push({ id: `JOKER-${i}`, rank: "JOKER", suit: null, points: 0 });
  }
  return cards;
}

export function formatCard(card: Card): string {
  if (card.rank === "JOKER" || card.suit == null) return "Joker";
  return `${card.rank}${SUIT_MARK[card.suit]}`;
}

export function allCardIds(groups: readonly (readonly Card[])[]): string[] {
  return groups.flat().map((card) => card.id);
}
