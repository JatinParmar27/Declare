import { handTotal, type Card } from "./cards.ts";
import type { GameState, Phase, Ranking, RoundResult } from "./game.ts";

export interface PlayerView {
  you: { id: string; name: string; hand: Card[]; total: number; cumulativeScore: number };
  opponents: { id: string; name: string; handSize: number; cumulativeScore: number }[];
  stockCount: number;
  canDrawStock: boolean;
  rounds: RoundResult[];
  faceUp: { playerId: string; playerName: string; cards: Card[] } | null;
  roundNumber: number;
  roundLimit: number;
  phase: Phase;
  currentPlayerId: string | null;
  turnSecondsLeft: number | null;
  youMayDeclare: boolean;
  youMustWait: boolean;
  lastRound: RoundResult | null;
  cumulative: { id: string; name: string; score: number }[];
  rankings: Ranking[] | null;
}

export function viewFor(state: GameState, playerId: string, now = Date.now()): PlayerView {
  const selfIndex = state.players.findIndex((player) => player.id === playerId);
  const self = state.players[selfIndex];
  if (!self) throw new Error("Unknown player.");
  const current = state.phase === "playing" ? state.players[state.currentPlayerIndex] : null;
  const faceUpPlayer = state.faceUp ? state.players.find((player) => player.id === state.faceUp!.playerId) : undefined;
  const opponents = Array.from({ length: state.players.length - 1 }, (_, index) => {
    const player = state.players[(selfIndex + 1 + index) % state.players.length];
    return {
      id: player.id,
      name: player.name,
      handSize: player.hand.length,
      cumulativeScore: player.cumulativeScore,
    };
  });
  return {
    you: {
      id: self.id,
      name: self.name,
      hand: self.hand.map((card) => ({ ...card })),
      total: handTotal(self.hand),
      cumulativeScore: self.cumulativeScore,
    },
    opponents,
    stockCount: state.stock.length,
    canDrawStock: state.stock.length + state.buried.length > 0,
    rounds: structuredClone(state.rounds),
    faceUp: state.faceUp
      ? {
          playerId: state.faceUp.playerId,
          playerName: faceUpPlayer?.name ?? state.faceUp.playerId,
          cards: state.faceUp.cards.map((card) => ({ ...card })),
        }
      : null,
    roundNumber: state.roundNumber,
    roundLimit: state.roundLimit,
    phase: state.phase,
    currentPlayerId: current?.id ?? null,
    turnSecondsLeft:
      state.turnExpiresAt == null
        ? null
        : Math.min(30, Math.max(0, Math.ceil((state.turnExpiresAt - now) / 1000))),
    youMayDeclare: current?.id === playerId && handTotal(self.hand) <= 10 && state.phase === "playing",
    youMustWait: current?.id !== playerId && state.phase === "playing",
    lastRound: state.rounds.length === 0 ? null : structuredClone(state.rounds[state.rounds.length - 1]),
    cumulative: state.players.map((player) => ({ id: player.id, name: player.name, score: player.cumulativeScore })),
    rankings: state.rankings ? structuredClone(state.rankings) : null,
  };
}
