import { createDeck, handTotal, isJoker, type Card } from "./cards.ts";
import type { Rng } from "./rng.ts";
import { describeScore, scoreRound, type RoundScore } from "./scoring.ts";

export const TURN_MS = 20_000;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 15;
export const DECLARE_LIMIT = 10;
export const MIN_ROUNDS = 1;
export const MAX_ROUNDS = 25;

export type GameError =
  | "not_your_turn"
  | "round_not_in_play"
  | "turn_expired"
  | "turn_not_expired"
  | "hand_above_declare_limit"
  | "discard_empty"
  | "card_not_in_hand"
  | "joker_cannot_be_discarded"
  | "mixed_rank_discard"
  | "no_discard_to_draw"
  | "cannot_draw_own_discard"
  | "discard_card_unavailable"
  | "stock_empty"
  | "round_still_active"
  | "match_over";

export type Draw =
  | { type: "stock" }
  | { type: "discard"; cardId: string };

export interface PlayMove {
  discardIds: string[];
  draw: Draw;
}

export interface PlayerState {
  id: string;
  name: string;
  hand: Card[];
  cumulativeScore: number;
}

export interface FaceUpDiscard {
  playerId: string;
  cards: Card[];
}

export interface RoundResult {
  roundNumber: number;
  declarerId: string;
  automatic: boolean;
  lowestTotal: number;
  cutters: string[];
  nextStarterId: string;
  explanation: string;
  scores: (RoundScore & { hand: Card[] })[];
}

export interface Ranking {
  playerId: string;
  name: string;
  cumulativeScore: number;
  rank: number;
}

export type Phase = "playing" | "round_end" | "match_end";

export interface GameState {
  players: PlayerState[];
  roundNumber: number;
  phase: Phase;
  stock: Card[];
  buried: Card[];
  faceUp: FaceUpDiscard | null;
  currentPlayerIndex: number;
  turnExpiresAt: number | null;
  rounds: RoundResult[];
  rankings: Ranking[] | null;
  roundLimit: number;
}

export type ActionResult = { ok: true; state: GameState } | { ok: false; error: GameError };

export interface PositionInput {
  players: { id?: string; name: string; hand: Card[]; cumulativeScore?: number }[];
  stock?: Card[];
  buried?: Card[];
  faceUp?: FaceUpDiscard | null;
  roundNumber?: number;
  rounds?: RoundResult[];
  roundLimit?: number;
  currentPlayerId: string;
  now?: number;
  rng: Rng;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function refillStock(state: GameState, rng: Rng): void {
  if (state.stock.length === 0 && state.buried.length > 0) {
    state.stock = rng.shuffle(state.buried);
    state.buried = [];
  }
}

function playerIndex(state: GameState, playerId: string): number {
  return state.players.findIndex((player) => player.id === playerId);
}

function currentPlayer(state: GameState): PlayerState {
  return state.players[state.currentPlayerIndex];
}

function allJokers(hand: readonly Card[]): boolean {
  return hand.length > 0 && hand.every(isJoker);
}

function finishMatch(state: GameState): void {
  const sorted = state.players
    .map((player, index) => ({ player, index }))
    .sort((a, b) => a.player.cumulativeScore - b.player.cumulativeScore || a.index - b.index);

  const rankings: Ranking[] = [];
  let rank = 1;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i].player.cumulativeScore !== sorted[i - 1].player.cumulativeScore) rank += 1;
    rankings.push({
      playerId: sorted[i].player.id,
      name: sorted[i].player.name,
      cumulativeScore: sorted[i].player.cumulativeScore,
      rank,
    });
  }
  state.rankings = rankings;
  state.phase = "match_end";
  state.turnExpiresAt = null;
}

function resolveDeclaration(state: GameState, declarerId: string, automatic: boolean, rng: Rng): void {
  const totals = state.players.map((player) => ({
    playerId: player.id,
    total: handTotal(player.hand),
    hand: player.hand.map((card) => ({ ...card })),
  }));
  const scored = scoreRound(
    declarerId,
    totals.map((total) => ({ playerId: total.playerId, total: total.total })),
  );
  const scoreById = new Map(scored.scores.map((score) => [score.playerId, score.roundScore]));

  for (const player of state.players) {
    player.cumulativeScore += scoreById.get(player.id) ?? 0;
  }

  const orderedLowest = state.players
    .map((player) => player.id)
    .filter((id) => scored.lowestPlayerIds.includes(id));
  const nextStarterId = orderedLowest.length === 1 ? orderedLowest[0] : orderedLowest[rng.int(orderedLowest.length)];

  state.rounds.push({
    roundNumber: state.roundNumber,
    declarerId,
    automatic,
    lowestTotal: scored.lowestTotal,
    cutters: scored.cutters,
    nextStarterId,
    explanation: describeScore(scored, declarerId, (id) => state.players.find((player) => player.id === id)?.name ?? id),
    scores: totals.map((total) => ({
      playerId: total.playerId,
      total: total.total,
      roundScore: scoreById.get(total.playerId) ?? 0,
      hand: total.hand,
    })),
  });

  state.turnExpiresAt = null;
  if (state.roundNumber >= state.roundLimit) finishMatch(state);
  else state.phase = "round_end";
}

function beginTurn(state: GameState, rng: Rng, now: number): void {
  if (state.phase !== "playing") return;
  const player = currentPlayer(state);
  if (allJokers(player.hand)) {
    resolveDeclaration(state, player.id, true, rng);
    return;
  }
  state.turnExpiresAt = now + TURN_MS;
}

function dealTo(playerCount: number, starterIndex: number, deck: Card[]): { hands: Card[][]; stock: Card[] } {
  const hands: Card[][] = Array.from({ length: playerCount }, () => []);
  let cursor = 0;
  for (let cardNumber = 0; cardNumber < 5; cardNumber++) {
    for (let step = 0; step < playerCount; step++) {
      const seat = (starterIndex + step) % playerCount;
      hands[seat].push(deck[cursor]);
      cursor += 1;
    }
  }
  return { hands, stock: deck.slice(cursor) };
}

function layoutRound(
  players: PlayerState[],
  starterIndex: number,
  deck: Card[],
  roundNumber: number,
  rounds: RoundResult[],
  roundLimit: number,
): GameState {
  const dealt = dealTo(players.length, starterIndex, deck);
  players.forEach((player, index) => {
    player.hand = dealt.hands[index];
  });
  return {
    players,
    roundNumber,
    phase: "playing",
    stock: dealt.stock,
    buried: [],
    faceUp: null,
    currentPlayerIndex: starterIndex,
    turnExpiresAt: null,
    rounds,
    rankings: null,
    roundLimit,
  };
}

export function createMatch(names: readonly string[], rng: Rng, now = Date.now(), roundLimit = 7): GameState {
  if (names.length < MIN_PLAYERS || names.length > MAX_PLAYERS) {
    throw new Error(`A match needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players.`);
  }
  const roundsToPlay = Math.floor(roundLimit);
  if (roundsToPlay < MIN_ROUNDS || roundsToPlay > MAX_ROUNDS) {
    throw new Error(`A match is ${MIN_ROUNDS} to ${MAX_ROUNDS} rounds.`);
  }
  const players: PlayerState[] = names.map((name, index) => ({
    id: `p${index + 1}`,
    name: name.trim() || `Player ${index + 1}`,
    hand: [],
    cumulativeScore: 0,
  }));
  const starterIndex = rng.int(players.length);
  const state = layoutRound(players, starterIndex, rng.shuffle(createDeck()), 1, [], roundsToPlay);
  beginTurn(state, rng, now);
  return state;
}

export function createMatchFromPosition(input: PositionInput): GameState {
  if (input.players.length < MIN_PLAYERS || input.players.length > MAX_PLAYERS) {
    throw new Error(`A match needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players.`);
  }
  const players: PlayerState[] = input.players.map((player, index) => ({
    id: player.id ?? `p${index + 1}`,
    name: player.name,
    hand: player.hand.map((card) => ({ ...card })),
    cumulativeScore: player.cumulativeScore ?? 0,
  }));
  const ids = new Set<string>();
  for (const card of [
    ...players.flatMap((player) => player.hand),
    ...(input.stock ?? []),
    ...(input.buried ?? []),
    ...(input.faceUp?.cards ?? []),
  ]) {
    if (ids.has(card.id)) throw new Error(`Duplicate card id ${card.id}.`);
    ids.add(card.id);
  }
  const currentPlayerIndex = players.findIndex((player) => player.id === input.currentPlayerId);
  if (currentPlayerIndex < 0) throw new Error("Current player is not in the match.");
  const roundsToPlay = Math.floor(input.roundLimit ?? 7);
  if (roundsToPlay < MIN_ROUNDS || roundsToPlay > MAX_ROUNDS) {
    throw new Error(`A match is ${MIN_ROUNDS} to ${MAX_ROUNDS} rounds.`);
  }
  const state: GameState = {
    players,
    roundNumber: input.roundNumber ?? 1,
    phase: "playing",
    stock: (input.stock ?? []).map((card) => ({ ...card })),
    buried: (input.buried ?? []).map((card) => ({ ...card })),
    faceUp: input.faceUp
      ? { playerId: input.faceUp.playerId, cards: input.faceUp.cards.map((card) => ({ ...card })) }
      : null,
    currentPlayerIndex,
    turnExpiresAt: null,
    rounds: clone(input.rounds ?? []),
    rankings: null,
    roundLimit: roundsToPlay,
  };
  beginTurn(state, input.rng, input.now ?? Date.now());
  return state;
}

export function dealNextRound(state: GameState, rng: Rng, now = Date.now()): ActionResult {
  if (state.phase === "match_end") return { ok: false, error: "match_over" };
  if (state.phase !== "round_end") return { ok: false, error: "round_still_active" };
  const previous = state.rounds[state.rounds.length - 1];
  const starterIndex = playerIndex(state, previous.nextStarterId);
  const next = layoutRound(
    state.players.map((player) => ({ ...player, hand: [] })),
    starterIndex,
    rng.shuffle(createDeck()),
    state.roundNumber + 1,
    clone(state.rounds),
    state.roundLimit,
  );
  beginTurn(next, rng, now);
  return { ok: true, state: next };
}

function turnError(state: GameState, playerId: string, now: number): GameError | null {
  if (state.phase !== "playing") return "round_not_in_play";
  if (currentPlayer(state).id !== playerId) return "not_your_turn";
  if (state.turnExpiresAt != null && now >= state.turnExpiresAt) return "turn_expired";
  return null;
}

export function canDeclare(state: GameState, playerId: string, now = Date.now()): boolean {
  if (turnError(state, playerId, now)) return false;
  return handTotal(currentPlayer(state).hand) <= DECLARE_LIMIT;
}

export function declare(state: GameState, playerId: string, rng: Rng, now = Date.now()): ActionResult {
  const error = turnError(state, playerId, now);
  if (error) return { ok: false, error };
  if (handTotal(currentPlayer(state).hand) > DECLARE_LIMIT) {
    return { ok: false, error: "hand_above_declare_limit" };
  }
  const next = clone(state);
  resolveDeclaration(next, playerId, false, rng);
  return { ok: true, state: next };
}

function discardError(hand: readonly Card[], discardIds: readonly string[]): GameError | null {
  if (discardIds.length === 0) return "discard_empty";
  if (new Set(discardIds).size !== discardIds.length) return "card_not_in_hand";
  const chosen: Card[] = [];
  for (const id of discardIds) {
    const card = hand.find((candidate) => candidate.id === id);
    if (!card) return "card_not_in_hand";
    chosen.push(card);
  }
  if (chosen.some(isJoker)) return "joker_cannot_be_discarded";
  if (new Set(chosen.map((card) => card.rank)).size !== 1) return "mixed_rank_discard";
  return null;
}

function drawError(state: GameState, playerId: string, draw: Draw): GameError | null {
  if (draw.type === "discard") {
    if (!state.faceUp || state.faceUp.cards.length === 0) return "no_discard_to_draw";
    if (state.faceUp.playerId === playerId) return "cannot_draw_own_discard";
    if (!state.faceUp.cards.some((card) => card.id === draw.cardId)) return "discard_card_unavailable";
    return null;
  }
  if (state.stock.length + state.buried.length === 0) return "stock_empty";
  return null;
}

export function legalPlays(state: GameState, playerId: string, now = Date.now()): PlayMove[] {
  if (turnError(state, playerId, now)) return [];
  const hand = currentPlayer(state).hand;
  const byRank = new Map<string, Card[]>();
  for (const card of hand) {
    if (isJoker(card)) continue;
    const group = byRank.get(card.rank) ?? [];
    group.push(card);
    byRank.set(card.rank, group);
  }

  const discardSets: string[][] = [];
  for (const group of byRank.values()) {
    const count = group.length;
    for (let mask = 1; mask < 1 << count; mask++) {
      const ids: string[] = [];
      for (let bit = 0; bit < count; bit++) if (mask & (1 << bit)) ids.push(group[bit].id);
      discardSets.push(ids);
    }
  }

  const draws: Draw[] = [];
  if (state.faceUp && state.faceUp.playerId !== playerId) {
    for (const card of state.faceUp.cards) draws.push({ type: "discard", cardId: card.id });
  }
  if (state.stock.length + state.buried.length > 0) draws.push({ type: "stock" });

  const moves: PlayMove[] = [];
  for (const discardIds of discardSets) {
    for (const draw of draws) moves.push({ discardIds, draw });
  }
  return moves;
}

export function play(
  state: GameState,
  playerId: string,
  discardIds: readonly string[],
  draw: Draw,
  rng: Rng,
  now = Date.now(),
): ActionResult {
  const error = turnError(state, playerId, now) ?? discardError(currentPlayer(state).hand, discardIds) ?? drawError(state, playerId, draw);
  if (error) return { ok: false, error };

  const next = clone(state);
  const player = currentPlayer(next);
  const held: Card[] = [];
  player.hand = player.hand.filter((card) => {
    if (!discardIds.includes(card.id)) return true;
    held.push(card);
    return false;
  });
  held.sort((a, b) => discardIds.indexOf(a.id) - discardIds.indexOf(b.id));

  if (draw.type === "discard") {
    const taken = next.faceUp!.cards.find((card) => card.id === draw.cardId)!;
    next.faceUp = {
      playerId: next.faceUp!.playerId,
      cards: next.faceUp!.cards.filter((card) => card.id !== draw.cardId),
    };
    player.hand.push(taken);
  }

  if (draw.type === "stock") {
    refillStock(next, rng);
    const drawn = next.stock.pop();
    if (!drawn) return { ok: false, error: "stock_empty" };
    player.hand.push(drawn);
  }

  if (next.faceUp && next.faceUp.cards.length > 0) next.buried.push(...next.faceUp.cards);
  next.faceUp = { playerId, cards: held };
  refillStock(next, rng);
  next.currentPlayerIndex = (next.currentPlayerIndex + 1) % next.players.length;
  beginTurn(next, rng, now);
  return { ok: true, state: next };
}

export function timeout(state: GameState, playerId: string, rng: Rng, now = Date.now()): ActionResult {
  if (state.phase !== "playing") return { ok: false, error: "round_not_in_play" };
  if (currentPlayer(state).id !== playerId) return { ok: false, error: "not_your_turn" };
  if (state.turnExpiresAt == null || now < state.turnExpiresAt) return { ok: false, error: "turn_not_expired" };
  const next = clone(state);
  next.currentPlayerIndex = (next.currentPlayerIndex + 1) % next.players.length;
  beginTurn(next, rng, now);
  return { ok: true, state: next };
}

export function activePlayerId(state: GameState): string | null {
  if (state.phase !== "playing") return null;
  return currentPlayer(state).id;
}
