import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scoreRound } from "../src/engine/scoring.ts";

function totals(rows: [string, number][]) {
  return rows.map(([playerId, total]) => ({ playerId, total }));
}

function scoresOf(rows: [string, number][]) {
  return Object.fromEntries(scoreRound("X", totals(rows)).scores.map((score) => [score.playerId, score.roundScore]));
}

describe("scoreRound", () => {
  it("declarer sole lowest scores 0 and others score their hands", () => {
    const result = scoreRound("X", totals([["X", 2], ["Y", 8], ["Z", 12], ["W", 20]]));
    assert.deepEqual(scoresOf([["X", 2], ["Y", 8], ["Z", 12], ["W", 20]]), { X: 0, Y: 8, Z: 12, W: 20 });
    assert.deepEqual(result.cutters, []);
    assert.equal(result.declarerIsLowest, true);
  });

  it("players tied with the declarer for the lowest hand all score 0", () => {
    const result = scoreRound("X", totals([["X", 7], ["Y", 7], ["Z", 15], ["W", 20]]));
    assert.deepEqual(scoresOf([["X", 7], ["Y", 7], ["Z", 15], ["W", 20]]), { X: 0, Y: 0, Z: 15, W: 20 });
    assert.deepEqual(result.cutters, []);
  });

  it("one cutter gives the declarer the sum of every hand", () => {
    const result = scoreRound("X", totals([["X", 7], ["Y", 26], ["Z", 3], ["W", 20]]));
    assert.deepEqual(scoresOf([["X", 7], ["Y", 26], ["Z", 3], ["W", 20]]), { X: 56, Y: 26, Z: 0, W: 20 });
    assert.deepEqual(result.cutters, ["Z"]);
    assert.equal(7 + 26 + 3 + 20, 56);
  });

  it("several cutters all score 0 and the declarer still takes the combined total", () => {
    const result = scoreRound("X", totals([["X", 7], ["Y", 5], ["Z", 5], ["W", 20]]));
    assert.deepEqual(scoresOf([["X", 7], ["Y", 5], ["Z", 5], ["W", 20]]), { X: 37, Y: 0, Z: 0, W: 20 });
    assert.deepEqual(result.cutters, ["Y", "Z"]);
  });

  it("a hand lower than the declarer scores its own total when it is not the minimum", () => {
    assert.deepEqual(scoresOf([["X", 10], ["Y", 4], ["Z", 6], ["W", 10]]), { X: 30, Y: 0, Z: 6, W: 10 });
  });
});
