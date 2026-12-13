import { useCallback, useEffect, useRef, useState } from "react";
import type { Card } from "@engine/cards.ts";
import {
  createMatch,
  dealNextRound,
  declare,
  play,
  timeout,
  type Draw,
  type GameState,
} from "@engine/game.ts";
import { mulberry32, type Rng } from "@engine/rng.ts";

export type EndStep = "reveal" | "board" | "final";

const COPY: Record<string, string> = {
  joker_cannot_be_discarded: "Jokers stay in your hand.",
  mixed_rank_discard: "Only matching ranks can be discarded together.",
  cannot_draw_own_discard: "You can't take back your own discard.",
  stock_empty: "The stock is empty. Take a face-up card.",
  no_discard_to_draw: "There is no card to take from the discard.",
  hand_above_declare_limit: "You can declare only at 10 or less.",
  turn_expired: "That turn already ended.",
  not_your_turn: "Wait for your turn.",
  discard_empty: "Choose at least one card.",
  card_not_in_hand: "Those cards are not in your hand.",
  discard_card_unavailable: "That card is not on top of the discard.",
};

function say(error: string): string {
  return COPY[error] ?? "That play is not allowed.";
}

export function useGame() {
  const rng = useRef<Rng>(mulberry32(Date.now() % 1_000_000));
  const [state, setState] = useState<GameState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [handOpen, setHandOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [endStep, setEndStep] = useState<EndStep>("reveal");
  const expired = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const current = stateRef.current;
    if (!current || current.phase !== "playing" || current.turnExpiresAt == null) return;
    if (now < current.turnExpiresAt) return;
    const key = `${current.roundNumber}:${current.currentPlayerIndex}:${current.turnExpiresAt}`;
    if (expired.current === key) return;
    expired.current = key;
    const playerId = current.players[current.currentPlayerIndex].id;
    const result = timeout(current, playerId, rng.current, now);
    if (!result.ok) {
      expired.current = null;
      setNotice(say(result.error));
      return;
    }
    setHandOpen(false);
    setNotice(`${current.players[current.currentPlayerIndex].name}'s turn timed out. Their hand stayed the same.`);
    setState(result.state);
    if (result.state.phase !== "playing") setEndStep("reveal");
  }, [now]);

  const start = useCallback((names: string[]) => {
    const match = createMatch(names, rng.current, Date.now());
    setState(match);
    setHandOpen(false);
    setNotice(null);
    setEndStep(match.phase === "playing" ? "reveal" : "reveal");
  }, []);

  const look = useCallback(() => setHandOpen(true), []);
  const cover = useCallback(() => setHandOpen(false), []);

  const playCards = useCallback((discardIds: string[], draw: Draw, cards: Card[]) => {
    const current = stateRef.current;
    if (!current || current.phase !== "playing") return;
    const player = current.players[current.currentPlayerIndex];
    const result = play(current, player.id, discardIds, draw, rng.current, Date.now());
    if (!result.ok) {
      setNotice(say(result.error));
      return;
    }
    const names = cards.map((card) => (card.rank === "JOKER" ? "Joker" : card.rank)).join(" ");
    setNotice(`${player.name} discarded ${names}.`);
    setHandOpen(false);
    setState(result.state);
    if (result.state.phase !== "playing") setEndStep("reveal");
  }, []);

  const declareHand = useCallback(() => {
    const current = stateRef.current;
    if (!current || current.phase !== "playing") return;
    const player = current.players[current.currentPlayerIndex];
    const result = declare(current, player.id, rng.current, Date.now());
    if (!result.ok) {
      setNotice(say(result.error));
      return;
    }
    setNotice(null);
    setHandOpen(false);
    setEndStep("reveal");
    setState(result.state);
  }, []);

  const showBoard = useCallback(() => setEndStep("board"), []);

  const continueMatch = useCallback(() => {
    const current = stateRef.current;
    if (!current) return;
    if (current.phase === "match_end") {
      setEndStep("final");
      return;
    }
    const result = dealNextRound(current, rng.current, Date.now());
    if (!result.ok) {
      setNotice(say(result.error));
      return;
    }
    setNotice(null);
    setHandOpen(false);
    setEndStep("reveal");
    setState(result.state);
  }, []);

  const again = useCallback(() => {
    const current = stateRef.current;
    if (!current) return;
    start(current.players.map((player) => player.name));
  }, [start]);

  return {
    state,
    now,
    handOpen,
    notice,
    endStep,
    start,
    look,
    cover,
    playCards,
    declareHand,
    showBoard,
    continueMatch,
    again,
    leave: () => setState(null),
  };
}
