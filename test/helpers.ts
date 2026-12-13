import { pointsFor, type Card, type Rank, type Suit } from "../src/engine/cards.ts";
import type { Rng } from "../src/engine/rng.ts";

let seq = 0;

export function card(rank: Rank, suit: Suit | null = rank === "JOKER" ? null : "hearts", id?: string): Card {
  seq += 1;
  return {
    id: id ?? `c${seq}-${rank}`,
    rank,
    suit: rank === "JOKER" ? null : suit,
    points: pointsFor(rank),
  };
}

/** Shuffle keeps order. int() returns scripted values, then throws. */
export function scriptedRng(ints: number[] = []): Rng {
  let cursor = 0;
  return {
    next: () => 0,
    int(max: number) {
      if (cursor >= ints.length) throw new Error(`Unexpected rng.int(${max}).`);
      const value = ints[cursor];
      cursor += 1;
      return value % max;
    },
    shuffle<T>(items: readonly T[]): T[] {
      return items.slice();
    },
  };
}

export function quietRng(): Rng {
  return {
    next: () => 0,
    int: () => 0,
    shuffle<T>(items: readonly T[]): T[] {
      return items.slice();
    },
  };
}
