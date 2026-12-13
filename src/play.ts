import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { formatCard, handTotal } from "./engine/cards.ts";
import {
  createMatch,
  dealNextRound,
  declare,
  legalPlays,
  play,
  timeout,
  type GameState,
} from "./engine/game.ts";
import { mulberry32 } from "./engine/rng.ts";

const rng = mulberry32(Date.now() % 1_000_000);
const rl = readline.createInterface({ input, output });

function printState(state: GameState): void {
  if (state.phase !== "playing") {
    const round = state.rounds[state.rounds.length - 1];
    console.log(`\n${round.explanation}`);
    for (const score of round.scores) {
      const name = state.players.find((player) => player.id === score.playerId)?.name ?? score.playerId;
      console.log(`  ${name}: ${score.hand.map(formatCard).join(" ")} = ${score.total} → ${score.roundScore}`);
    }
    console.log("\nCumulative");
    for (const player of state.players) console.log(`  ${player.name}: ${player.cumulativeScore}`);
    if (state.phase === "match_end") {
      console.log("\nFinal ranking");
      for (const row of state.rankings ?? []) console.log(`  ${row.rank}. ${row.name} — ${row.cumulativeScore}`);
    }
    return;
  }

  const player = state.players[state.currentPlayerIndex];
  const total = handTotal(player.hand);
  console.log(`\nRound ${state.roundNumber} · ${player.name}'s turn · hand ${total}`);
  console.log(`Stock: ${state.stock.length} face down`);
  if (state.faceUp) {
    const owner = state.players.find((candidate) => candidate.id === state.faceUp!.playerId)?.name;
    console.log(`Discard from ${owner}: ${state.faceUp.cards.map(formatCard).join(" ")}`);
  } else {
    console.log("Discard: empty");
  }
  player.hand.forEach((entry, index) => {
    console.log(`  ${index + 1}. ${formatCard(entry)}${entry.rank === "JOKER" ? "" : ` (${entry.points})`}`);
  });
  if (total <= 10) console.log("Declare is available.");
  console.log("Commands: d declare · p <cards> stock · p <cards> discard <n> · t timeout · q quit");
  console.log("Card numbers are the hand positions above. Discard pile numbers count from the left.");
}

async function ask(prompt: string): Promise<string> {
  return (await rl.question(prompt)).trim();
}

async function main(): Promise<void> {
  console.log("DECLARE — local hot-seat\n");
  const raw = await ask("How many players? (4-12) ");
  const count = Number(raw);
  if (!Number.isInteger(count) || count < 4 || count > 12) {
    console.log("Need a whole number from 4 to 12.");
    rl.close();
    return;
  }
  const names: string[] = [];
  for (let index = 0; index < count; index++) {
    const name = await ask(`Name for seat ${index + 1}: `);
    names.push(name || `Player ${index + 1}`);
  }

  let state = createMatch(names, rng);
  while (state.phase !== "match_end") {
    printState(state);
    if (state.phase === "round_end") {
      const next = await ask("\nPress Enter for the next round, or q to quit. ");
      if (next === "q") break;
      const dealt = dealNextRound(state, rng);
      if (!dealt.ok) {
        console.log(dealt.error);
        break;
      }
      state = dealt.state;
      continue;
    }

    const player = state.players[state.currentPlayerIndex];
    const duringTurn = (state.turnExpiresAt ?? Date.now() + 1) - 1;
    const command = await ask("\n> ");
    if (command === "q") break;
    if (command === "d") {
      const result = declare(state, player.id, rng, duringTurn);
      console.log(result.ok ? "Declared." : result.error);
      if (result.ok) state = result.state;
      continue;
    }
    if (command === "t") {
      const result = timeout(state, player.id, rng, state.turnExpiresAt ?? Date.now());
      console.log(result.ok ? "Turn skipped. The hand is unchanged." : result.error);
      if (result.ok) state = result.state;
      continue;
    }

    const match = command.match(/^p\s+([\d,\s]+)\s+(stock|discard)(?:\s+(\d+))?$/i);
    if (!match) {
      console.log("Could not read that command.");
      continue;
    }
    const indexes = match[1].split(/[,\s]+/).filter(Boolean).map((value) => Number(value) - 1);
    const discardIds = indexes.map((index) => player.hand[index]?.id).filter((id): id is string => Boolean(id));
    if (discardIds.length !== indexes.length) {
      console.log("Those card numbers are not in the hand.");
      continue;
    }
    const draw =
      match[2].toLowerCase() === "stock"
        ? ({ type: "stock" } as const)
        : ({ type: "discard", cardId: state.faceUp?.cards[Number(match[3] ?? 1) - 1]?.id ?? "" } as const);
    const result = play(state, player.id, discardIds, draw, rng, duringTurn);
    console.log(result.ok ? "Played." : result.error);
    if (result.ok) state = result.state;
  }

  if (state.phase === "match_end") printState(state);
  rl.close();
}

main().catch((error: unknown) => {
  console.error(error);
  rl.close();
  process.exitCode = 1;
});
