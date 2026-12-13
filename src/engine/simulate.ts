import { createDeck } from "./cards.ts";
import { createMatch, dealNextRound, declare, legalPlays, play, timeout, type GameState } from "./game.ts";
import { mulberry32 } from "./rng.ts";

function cardIds(state: GameState): string[] {
  return [
    ...state.players.flatMap((player) => player.hand),
    ...state.stock,
    ...state.buried,
    ...(state.faceUp?.cards ?? []),
  ].map((card) => card.id);
}

export function cardsAreConserved(state: GameState): boolean {
  const ids = cardIds(state);
  const deckIds = new Set(createDeck().map((card) => card.id));
  return ids.length === deckIds.size && ids.every((id) => deckIds.has(id)) && new Set(ids).size === ids.length;
}

/** Plays a full seven-round match. Declares whenever the hand total is 10 or less. */
export function simulateMatch(playerCount: number, seed: number): GameState {
  const rng = mulberry32(seed);
  let state = createMatch(
    Array.from({ length: playerCount }, (_, index) => `Player ${index + 1}`),
    rng,
    0,
  );
  let guard = 0;
  let actionsThisRound = 0;
  while (state.phase !== "match_end") {
    if (++guard > 20_000) throw new Error(`Simulation did not finish (seed ${seed}).`);
    if (!cardsAreConserved(state)) throw new Error(`Card set changed (seed ${seed}).`);
    if (state.phase === "round_end") {
      const dealt = dealNextRound(state, rng, 0);
      if (!dealt.ok) throw new Error(dealt.error);
      state = dealt.state;
      actionsThisRound = 0;
      continue;
    }
    const playerId = state.players[state.currentPlayerIndex].id;
    const moves = legalPlays(state, playerId, 0);
    const mayDeclare = state.players[state.currentPlayerIndex].hand.reduce((sum, card) => sum + card.points, 0) <= 10;
    actionsThisRound += 1;
    if (mayDeclare && (moves.length === 0 || actionsThisRound > 40 || rng.int(2) === 0)) {
      const declared = declare(state, playerId, rng, 0);
      if (!declared.ok) throw new Error(declared.error);
      state = declared.state;
      continue;
    }
    if (moves.length === 0) {
      const skipped = timeout(state, playerId, rng, state.turnExpiresAt ?? 0);
      if (!skipped.ok) throw new Error(skipped.error);
      state = skipped.state;
      continue;
    }
    const move = moves[rng.int(moves.length)];
    const played = play(state, playerId, move.discardIds, move.draw, rng, 0);
    if (!played.ok) throw new Error(played.error);
    state = played.state;
  }
  if (!cardsAreConserved(state)) throw new Error(`Card set changed at the end (seed ${seed}).`);
  return state;
}
