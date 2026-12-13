import { simulateMatch } from "./engine/simulate.ts";

const finished = simulateMatch(4, 7);
console.log("DECLARE — seeded four-player match\n");
for (const round of finished.rounds) {
  console.log(`Round ${round.roundNumber}: ${round.explanation}`);
  for (const score of round.scores) {
    const name = finished.players.find((player) => player.id === score.playerId)?.name ?? score.playerId;
    const mark = score.playerId === round.declarerId ? " declarer" : "";
    console.log(`  ${name}${mark}: hand ${score.total}, round ${score.roundScore}`);
  }
  console.log("");
}
console.log("Final ranking");
for (const row of finished.rankings ?? []) {
  console.log(`  ${row.rank}. ${row.name} — ${row.cumulativeScore}`);
}
