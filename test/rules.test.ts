import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDeck, handTotal, pointsFor } from "../src/engine/cards.ts";
import {
  TURN_MS,
  createMatch,
  createMatchFromPosition,
  dealNextRound,
  declare,
  legalPlays,
  play,
  timeout,
  type GameState,
} from "../src/engine/game.ts";
import { mulberry32 } from "../src/engine/rng.ts";
import { cardsAreConserved, simulateMatch } from "../src/engine/simulate.ts";
import { viewFor } from "../src/engine/view.ts";
import { card, quietRng, scriptedRng } from "./helpers.ts";

const NOW = 1_000;

function names(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `Player ${index + 1}`);
}

function seat(state: GameState, id = "p1") {
  const player = state.players.find((candidate) => candidate.id === id);
  assert.ok(player);
  return player;
}

describe("setup and cards", () => {
  it("1. deals a four-player match", () => {
    const state = createMatch(names(4), scriptedRng([0]), NOW);
    assert.equal(state.players.length, 4);
    assert.equal(state.roundNumber, 1);
    assert.equal(state.faceUp, null);
    assert.equal(cardsAreConserved(state), true);
  });

  it("2. deals a twelve-player match", () => {
    const state = createMatch(names(12), scriptedRng([0]), NOW);
    assert.equal(state.players.length, 12);
    assert.equal(state.stock.length, 110 - 60);
    assert.equal(cardsAreConserved(state), true);
  });

  it("rejects tables outside 4 to 12", () => {
    assert.throws(() => createMatch(names(3), quietRng(), NOW));
    assert.throws(() => createMatch(names(13), quietRng(), NOW));
  });

  it("3. deals five cards to every player", () => {
    for (const count of [4, 12]) {
      const state = createMatch(names(count), mulberry32(count), NOW);
      for (const player of state.players) assert.equal(player.hand.length, 5);
      assert.equal(state.stock.length, 110 - count * 5);
    }
  });

  it("4. scores aces, face cards, and tens by the spec", () => {
    assert.equal(pointsFor("A"), 1);
    for (const rank of ["2", "3", "4", "5", "6", "7", "8", "9", "10"] as const) {
      assert.equal(pointsFor(rank), Number(rank));
    }
    assert.equal(pointsFor("J"), 10);
    assert.equal(pointsFor("Q"), 10);
    assert.equal(pointsFor("K"), 10);
    assert.equal(handTotal([card("A"), card("K"), card("7")]), 18);
  });

  it("builds two decks and six jokers", () => {
    const deck = createDeck();
    assert.equal(deck.length, 110);
    assert.equal(deck.filter((entry) => entry.rank === "JOKER").length, 6);
    assert.equal(new Set(deck.map((entry) => entry.id)).size, 110);
  });
});

describe("discards, draws, and the stock", () => {
  it("5. jokers are worth 0 and cannot be discarded", () => {
    const joker = card("JOKER");
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [card("2", "clubs")],
      players: [
        { name: "A", hand: [joker, card("5"), card("5", "spades"), card("9"), card("3")] },
        { name: "B", hand: [card("K")] },
        { name: "C", hand: [card("Q")] },
        { name: "D", hand: [card("J")] },
      ],
    });
    assert.equal(handTotal([joker]), 0);
    const discarded = play(state, "p1", [joker.id], { type: "stock" }, quietRng(), NOW);
    assert.deepEqual(discarded, { ok: false, error: "joker_cannot_be_discarded" });
  });

  it("6. discards a same-rank group and leaves every card in it face up", () => {
    const eightA = card("8", "hearts");
    const eightB = card("8", "spades");
    const eightC = card("8", "clubs");
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [card("2", "clubs")],
      players: [
        { name: "A", hand: [eightA, eightB, eightC, card("K"), card("3")] },
        { name: "B", hand: [card("Q")] },
        { name: "C", hand: [card("J")] },
        { name: "D", hand: [card("9")] },
      ],
    });
    const played = play(state, "p1", [eightA.id, eightB.id, eightC.id], { type: "stock" }, quietRng(), NOW);
    assert.equal(played.ok, true);
    if (!played.ok) return;
    assert.deepEqual(
      played.state.faceUp?.cards.map((entry) => entry.id),
      [eightA.id, eightB.id, eightC.id],
    );
    const draws = legalPlays(played.state, "p2", NOW).filter((move) => move.draw.type === "discard");
    assert.deepEqual(
      draws.map((move) => (move.draw.type === "discard" ? move.draw.cardId : "")).sort(),
      [eightA.id, eightB.id, eightC.id].sort(),
    );
  });

  it("7. rejects a mixed-rank discard, including cards that share a point value", () => {
    const jack = card("J");
    const queen = card("Q");
    const ten = card("10");
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [card("2")],
      players: [
        { name: "A", hand: [jack, queen, ten, card("K"), card("3")] },
        { name: "B", hand: [card("4")] },
        { name: "C", hand: [card("5")] },
        { name: "D", hand: [card("6")] },
      ],
    });
    assert.equal(play(state, "p1", [jack.id, queen.id], { type: "stock" }, quietRng(), NOW).ok, false);
    assert.equal(play(state, "p1", [jack.id, ten.id], { type: "stock" }, quietRng(), NOW).ok, false);
    const rejected = play(state, "p1", [jack.id, queen.id], { type: "stock" }, quietRng(), NOW);
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.error, "mixed_rank_discard");
  });

  it("8. discards several cards and draws exactly one", () => {
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [card("2", "clubs")],
      players: [
        { name: "A", hand: [card("8"), card("8", "spades"), card("8", "clubs"), card("K"), card("3")] },
        { name: "B", hand: [card("Q")] },
        { name: "C", hand: [card("J")] },
        { name: "D", hand: [card("9")] },
      ],
    });
    const before = seat(state).hand.length;
    const played = play(
      state,
      "p1",
      [state.players[0].hand[0].id, state.players[0].hand[1].id, state.players[0].hand[2].id],
      { type: "stock" },
      quietRng(),
      NOW,
    );
    assert.equal(played.ok, true);
    if (!played.ok) return;
    assert.equal(seat(played.state).hand.length, before - 3 + 1);
  });

  it("9. draws the next card from the stock", () => {
    const stockCard = card("2", "clubs", "stock-card");
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [card("9", "diamonds"), stockCard],
      players: [
        { name: "A", hand: [card("K"), card("3"), card("4"), card("5"), card("6")] },
        { name: "B", hand: [card("Q")] },
        { name: "C", hand: [card("J")] },
        { name: "D", hand: [card("7")] },
      ],
    });
    const played = play(state, "p1", [seat(state).hand[0].id], { type: "stock" }, quietRng(), NOW);
    assert.equal(played.ok, true);
    if (!played.ok) return;
    assert.equal(seat(played.state).hand.some((entry) => entry.id === stockCard.id), true);
    assert.equal(played.state.stock.some((entry) => entry.id === stockCard.id), false);
  });

  it("10. draws one card from the previous player's face-up discard and cannot take one's own", () => {
    const previous = card("6", "clubs", "previous");
    const own = card("4", "diamonds", "own-discard");
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p2",
      stock: [card("2")],
      faceUp: { playerId: "p1", cards: [previous] },
      players: [
        { name: "A", hand: [card("K")] },
        { name: "B", hand: [card("Q"), card("3"), card("9"), card("8"), card("7")] },
        { name: "C", hand: [card("J")] },
        { name: "D", hand: [card("5")] },
      ],
    });
    const played = play(state, "p2", [seat(state, "p2").hand[0].id], { type: "discard", cardId: previous.id }, quietRng(), NOW);
    assert.equal(played.ok, true);
    if (!played.ok) return;
    assert.equal(seat(played.state, "p2").hand.some((entry) => entry.id === previous.id), true);

    const ownPile = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [card("2", "spades")],
      faceUp: { playerId: "p1", cards: [own] },
      players: [
        { name: "A", hand: [card("K"), card("3"), card("9"), card("8"), card("7")] },
        { name: "B", hand: [card("Q")] },
        { name: "C", hand: [card("J")] },
        { name: "D", hand: [card("5")] },
      ],
    });
    const rejected = play(ownPile, "p1", [seat(ownPile).hand[0].id], { type: "discard", cardId: own.id }, quietRng(), NOW);
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.error, "cannot_draw_own_discard");
  });

  it("opens each round with an empty discard pile", () => {
    const state = createMatch(names(4), scriptedRng([1]), NOW);
    assert.equal(state.faceUp, null);
    const openingDraw = legalPlays(state, state.players[state.currentPlayerIndex].id, NOW);
    assert.equal(openingDraw.every((move) => move.draw.type === "stock"), true);
  });

  it("11. refills an empty stock from buried cards and keeps the new discard face up", () => {
    const buriedA = card("2", "clubs", "buried-a");
    const buriedB = card("3", "clubs", "buried-b");
    const top = card("6", "diamonds", "old-top");
    const discarded = card("K", "spades", "new-top");
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [],
      buried: [buriedA, buriedB],
      faceUp: { playerId: "p4", cards: [top] },
      players: [
        { name: "A", hand: [discarded, card("9"), card("8"), card("7"), card("4")] },
        { name: "B", hand: [card("Q")] },
        { name: "C", hand: [card("J")] },
        { name: "D", hand: [card("5")] },
      ],
    });
    const played = play(state, "p1", [discarded.id], { type: "stock" }, quietRng(), NOW);
    assert.equal(played.ok, true);
    if (!played.ok) return;
    assert.equal(played.state.faceUp?.cards[0].id, discarded.id);
    assert.equal(seat(played.state).hand.some((entry) => entry.id === buriedB.id), true);
    assert.equal(played.state.buried.some((entry) => entry.id === top.id) || played.state.stock.some((entry) => entry.id === top.id), true);
    assert.equal(played.state.faceUp?.cards.some((entry) => entry.id === top.id), false);
  });

  it("does not move the face-up discard into the stock when that is the only pile left", () => {
    const top = card("6", "diamonds", "only-discard");
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [],
      buried: [],
      faceUp: { playerId: "p4", cards: [top] },
      players: [
        { name: "A", hand: [card("K"), card("9"), card("8"), card("7"), card("4")] },
        { name: "B", hand: [card("Q")] },
        { name: "C", hand: [card("J")] },
        { name: "D", hand: [card("5")] },
      ],
    });
    const fromStock = play(state, "p1", [seat(state).hand[0].id], { type: "stock" }, quietRng(), NOW);
    assert.equal(fromStock.ok, false);
    if (!fromStock.ok) assert.equal(fromStock.error, "stock_empty");
    const fromDiscard = play(state, "p1", [seat(state).hand[0].id], { type: "discard", cardId: top.id }, quietRng(), NOW);
    assert.equal(fromDiscard.ok, true);
  });
});

describe("turns and declaration", () => {
  it("12. passes the turn clockwise", () => {
    const state = createMatch(names(4), scriptedRng([0]), NOW);
    assert.equal(state.currentPlayerIndex, 0);
    let cursor = state;
    for (let seatIndex = 0; seatIndex < 4; seatIndex++) {
      assert.equal(cursor.currentPlayerIndex, seatIndex % 4);
      const skipped = timeout(cursor, cursor.players[cursor.currentPlayerIndex].id, quietRng(), cursor.turnExpiresAt ?? 0);
      assert.equal(skipped.ok, true);
      if (!skipped.ok) return;
      cursor = skipped.state;
    }
    assert.equal(cursor.currentPlayerIndex, 0);
  });

  it("13. accepts a timeout at 20 seconds and rejects an earlier one", () => {
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [card("2")],
      players: [
        { name: "A", hand: [card("K"), card("Q"), card("J"), card("9"), card("8")] },
        { name: "B", hand: [card("7")] },
        { name: "C", hand: [card("6")] },
        { name: "D", hand: [card("5")] },
      ],
    });
    assert.equal(state.turnExpiresAt, NOW + TURN_MS);
    const early = timeout(state, "p1", quietRng(), NOW + TURN_MS - 1);
    assert.equal(early.ok, false);
    if (!early.ok) assert.equal(early.error, "turn_not_expired");
    const due = timeout(state, "p1", quietRng(), NOW + TURN_MS);
    assert.equal(due.ok, true);
    if (!due.ok) return;
    assert.equal(due.state.currentPlayerIndex, 1);
    assert.equal(due.state.turnExpiresAt, NOW + TURN_MS + TURN_MS);
  });

  it("14. a skipped player keeps the same cards", () => {
    const state = createMatch(names(4), mulberry32(4), NOW);
    const seatIndex = state.currentPlayerIndex;
    const before = state.players[seatIndex].hand.map((entry) => entry.id);
    const skipped = timeout(state, state.players[seatIndex].id, quietRng(), state.turnExpiresAt ?? 0);
    assert.equal(skipped.ok, true);
    if (!skipped.ok) return;
    assert.deepEqual(skipped.state.players[seatIndex].hand.map((entry) => entry.id), before);
  });

  it("15. allows a declaration at exactly 10", () => {
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      players: [
        { name: "A", hand: [card("K")] },
        { name: "B", hand: [card("Q"), card("A")] },
        { name: "C", hand: [card("J"), card("A", "spades")] },
        { name: "D", hand: [card("10"), card("A", "clubs")] },
      ],
    });
    assert.equal(handTotal(seat(state).hand), 10);
    const declared = declare(state, "p1", quietRng(), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    assert.equal(declared.state.phase, "round_end");
    assert.equal(declared.state.rounds[0].scores.find((score) => score.playerId === "p1")?.roundScore, 0);
  });

  it("16. rejects a declaration above 10", () => {
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      players: [
        { name: "A", hand: [card("K"), card("A")] },
        { name: "B", hand: [card("9")] },
        { name: "C", hand: [card("8")] },
        { name: "D", hand: [card("7")] },
      ],
    });
    const rejected = declare(state, "p1", quietRng(), NOW);
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.error, "hand_above_declare_limit");
  });

  it("17. rejects a declaration outside that player's turn", () => {
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      players: [
        { name: "A", hand: [card("K"), card("Q")] },
        { name: "B", hand: [card("A")] },
        { name: "C", hand: [card("8")] },
        { name: "D", hand: [card("7")] },
      ],
    });
    const rejected = declare(state, "p2", quietRng(), NOW);
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.error, "not_your_turn");
  });

  it("18. a declaration ends the round before any further play", () => {
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [card("2")],
      players: [
        { name: "A", hand: [card("4")] },
        { name: "B", hand: [card("9")] },
        { name: "C", hand: [card("8")] },
        { name: "D", hand: [card("7")] },
      ],
    });
    const declared = declare(state, "p1", quietRng(), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    const late = play(declared.state, "p2", [seat(declared.state, "p2").hand[0].id], { type: "stock" }, quietRng(), NOW);
    assert.equal(late.ok, false);
    if (!late.ok) assert.equal(late.error, "round_not_in_play");
  });

  it("a player at 10 or less may still play instead of declaring", () => {
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      stock: [card("2", "clubs")],
      players: [
        { name: "A", hand: [card("K")] },
        { name: "B", hand: [card("9")] },
        { name: "C", hand: [card("8")] },
        { name: "D", hand: [card("7")] },
      ],
    });
    const played = play(state, "p1", [seat(state).hand[0].id], { type: "stock" }, quietRng(), NOW);
    assert.equal(played.ok, true);
    if (!played.ok) return;
    assert.equal(played.state.phase, "playing");
  });

  it("an all-joker hand declares automatically", () => {
    const state = createMatchFromPosition({
      rng: scriptedRng(),
      now: NOW,
      currentPlayerId: "p1",
      players: [
        { name: "A", hand: [card("JOKER"), card("JOKER", null, "j2")] },
        { name: "B", hand: [card("9")] },
        { name: "C", hand: [card("8")] },
        { name: "D", hand: [card("7")] },
      ],
    });
    assert.equal(state.phase, "round_end");
    assert.equal(state.rounds[0].automatic, true);
    assert.equal(state.rounds[0].declarerId, "p1");
    assert.equal(state.rounds[0].scores.find((score) => score.playerId === "p1")?.roundScore, 0);
  });
});

describe("scoring through a match", () => {
  function position(hands: [string, ReturnType<typeof card>[]][], extras: { round?: number; cumulative?: number[]; current?: string } = {}) {
    return createMatchFromPosition({
      rng: scriptedRng(),
      now: NOW,
      roundNumber: extras.round ?? 1,
      currentPlayerId: extras.current ?? "p1",
      players: hands.map(([name, hand], index) => ({
        name,
        hand,
        cumulativeScore: extras.cumulative?.[index] ?? 0,
      })),
    });
  }

  it("19. the sole lowest declarer scores 0", () => {
    const state = position([["X", [card("2")]], ["Y", [card("8")]], ["Z", [card("Q"), card("2", "clubs")]], ["W", [card("K"), card("K", "spades")]]]);
    const declared = declare(state, "p1", scriptedRng(), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    assert.deepEqual(
      declared.state.rounds[0].scores.map((score) => score.roundScore),
      [0, 8, 12, 20],
    );
    assert.deepEqual(declared.state.rounds[0].cutters, []);
  });

  it("20. a tie for the lowest hand scores 0 for every tied player", () => {
    const state = position([["X", [card("7")]], ["Y", [card("7", "spades")]], ["Z", [card("K"), card("5")]], ["W", [card("K", "clubs"), card("Q")]]]);
    const declared = declare(state, "p1", scriptedRng([0]), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    assert.deepEqual(
      declared.state.rounds[0].scores.map((score) => score.roundScore),
      [0, 0, 15, 20],
    );
  });

  it("21. one other player cuts the declarer", () => {
    const state = position([
      ["X", [card("7")]],
      ["Y", [card("K"), card("Q"), card("6")]],
      ["Z", [card("3")]],
      ["W", [card("K", "clubs"), card("Q", "clubs")]],
    ]);
    const declared = declare(state, "p1", scriptedRng(), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    assert.deepEqual(declared.state.rounds[0].cutters, ["p3"]);
    assert.equal(declared.state.rounds[0].scores.find((score) => score.playerId === "p1")?.roundScore, 56);
  });

  it("22. and 23. tied cutters score 0 and the declarer scores every hand combined", () => {
    const state = position([
      ["X", [card("7")]],
      ["Y", [card("5")]],
      ["Z", [card("5", "spades")]],
      ["W", [card("K"), card("Q")]],
    ]);
    const declared = declare(state, "p1", scriptedRng([0]), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    assert.deepEqual(declared.state.rounds[0].cutters, ["p2", "p3"]);
    assert.deepEqual(
      declared.state.rounds[0].scores.map((score) => score.roundScore),
      [37, 0, 0, 20],
    );
  });

  it("24. cumulative scores carry across seven rounds", () => {
    let cumulative = [0, 0, 0, 0];
    for (let round = 1; round <= 7; round++) {
      const state = position(
        [
          ["A", [card("2", "hearts", `a-${round}`)]],
          ["B", [card("8", "hearts", `b-${round}`)]],
          ["C", [card("Q", "hearts", `c-${round}`), card("2", "clubs", `c2-${round}`)]],
          ["D", [card("K", "hearts", `d-${round}`), card("K", "spades", `d2-${round}`)]],
        ],
        { round, cumulative },
      );
      const declared = declare(state, "p1", scriptedRng(), NOW);
      assert.equal(declared.ok, true);
      if (!declared.ok) return;
      cumulative = declared.state.players.map((player) => player.cumulativeScore);
      assert.deepEqual(cumulative, [0, 8 * round, 12 * round, 20 * round]);
    }
  });

  it("25. the previous round winner starts the next round", () => {
    const state = position([["A", [card("2")]], ["B", [card("8")]], ["C", [card("9")]], ["D", [card("K")]]]);
    const declared = declare(state, "p1", scriptedRng(), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    const dealt = dealNextRound(declared.state, quietRng(), NOW);
    assert.equal(dealt.ok, true);
    if (!dealt.ok) return;
    assert.equal(dealt.state.players[dealt.state.currentPlayerIndex].id, "p1");
    assert.equal(dealt.state.roundNumber, 2);
    assert.equal(dealt.state.faceUp, null);
    assert.deepEqual(
      dealt.state.players.map((player) => player.cumulativeScore),
      declared.state.players.map((player) => player.cumulativeScore),
    );
  });

  it("26. a tie for the lowest hand picks the next starter from those players", () => {
    const state = position([
      ["A", [card("9")]],
      ["B", [card("3")]],
      ["C", [card("K")]],
      ["D", [card("3", "spades")]],
    ]);
    const declared = declare(state, "p1", scriptedRng([1]), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    assert.equal(declared.state.rounds[0].nextStarterId, "p4");
    const other = declare(state, "p1", scriptedRng([0]), NOW);
    assert.equal(other.ok, true);
    if (!other.ok) return;
    assert.equal(other.state.rounds[0].nextStarterId, "p2");
  });

  it("27. tied cumulative scores share first rank", () => {
    const state = position(
      [
        ["A", [card("A")]],
        ["B", [card("5")]],
        ["C", [card("5", "spades")]],
        ["D", [card("8")]],
      ],
      { round: 7, cumulative: [20, 15, 15, 40] },
    );
    const declared = declare(state, "p1", scriptedRng(), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    assert.equal(declared.state.phase, "match_end");
    const ranks = Object.fromEntries((declared.state.rankings ?? []).map((row) => [row.playerId, row.rank]));
    assert.deepEqual(ranks, { p1: 1, p2: 1, p3: 1, p4: 2 });
  });
});

describe("privacy and full matches", () => {
  it("hides opponent cards until the round is revealed", () => {
    const state = createMatch(names(4), mulberry32(9), NOW);
    const viewer = state.players[0].id;
    const view = viewFor(state, viewer, NOW);
    const hidden = state.players
      .filter((player) => player.id !== viewer)
      .flatMap((player) => player.hand.map((entry) => entry.id));
    const visible = JSON.stringify(view);
    for (const id of hidden) assert.equal(visible.includes(id), false);
    assert.equal(view.you.hand.length, 5);
    assert.ok(view.opponents.every((opponent) => opponent.handSize === 5));
  });

  it("reveals every hand on the round result", () => {
    const state = createMatchFromPosition({
      rng: quietRng(),
      now: NOW,
      currentPlayerId: "p1",
      players: [
        { name: "A", hand: [card("2")] },
        { name: "B", hand: [card("8")] },
        { name: "C", hand: [card("9")] },
        { name: "D", hand: [card("K")] },
      ],
    });
    const declared = declare(state, "p1", quietRng(), NOW);
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    const view = viewFor(declared.state, "p2", NOW);
    assert.equal(view.lastRound?.scores.length, 4);
    assert.ok(view.lastRound?.scores.every((score) => score.hand.length > 0));
  });

  it("finishes seeded four-player and twelve-player matches", () => {
    for (const [count, seed] of [[4, 11], [12, 12]] as const) {
      const finished = simulateMatch(count, seed);
      assert.equal(finished.phase, "match_end");
      assert.equal(finished.rounds.length, 7);
      assert.equal(cardsAreConserved(finished), true);
      assert.ok(finished.rankings && finished.rankings.some((row) => row.rank === 1));
    }
  });
});
