# DECLARE

Server-authoritative rules engine for DECLARE, a 4–12 player card game. One match is seven rounds. This package is the rules core: pure TypeScript, no client and no network yet.

link to play : https://declare-sm05.onrender.com

## Run

```bash
npm test
npm run demo
npm run play
```

`npm test` runs the rule suite. `npm run demo` prints one seeded four-player match. `npm run play` is a terminal hot-seat. `npm run table` starts the room server and the phone table on this computer.

`npm run host` builds the page and serves it on one link, port 8080 unless `PORT` is set. Put that on a server, give everyone the link, and one player hosts a room. The others open the same link and join with the 6-character code. The server deals, times the turns, and scores. Each phone receives only its own cards.

Requires Node.js 22 or newer. TypeScript runs directly in Node; there is no compile step.

## Locked rules

These came from the spec plus the decisions made before coding:

- The discard pile starts each round empty. The first player draws from the stock.
- A turn discards one non-joker, or several cards of the same rank, then draws exactly one card.
- The draw is the face-down stock, or one card from the previous player's face-up discard. A same-rank group stays face up, and the next player may take any one of those cards. You cannot take a discard you placed yourself.
- When the stock is empty, buried cards are shuffled into a new stock. The current face-up discard stays out of that shuffle until a later turn buries it.
- A hand of only jokers declares on its own. Any other hand of 10 or less may declare or keep playing. A hand above 10 cannot declare.
- The 20-second timer skips the turn and leaves the hand as it is.
- Scoring lives in `src/engine/scoring.ts`. Players at the lowest hand total score 0. If the declarer is not among them, those players cut the declarer and the declarer scores the sum of every hand.

## Layout

- `src/engine/scoring.ts` — round scores
- `src/engine/game.ts` — deal, turns, declare, stock, seven-round match
- `src/engine/view.ts` — what one player is allowed to see
- `src/engine/simulate.ts` — full-match check used by the tests and the demo
- `test/` — the rule cases from the spec

## Later phases

The engine is Phase 1. Still ahead: the table UI, private rooms over WebSockets, accounts and match history, device and network QA, then Android and iOS release builds. The server will keep this engine as the authority for shuffles, hands, turns, and scores.
