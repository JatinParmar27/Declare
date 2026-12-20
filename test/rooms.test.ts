import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { WebSocket } from "ws";
import { createDeck } from "../src/engine/cards.ts";
import {
  advance,
  callDeclare,
  deal,
  discard,
  enterRoom,
  gameView,
  openRoom,
  rankInterfaces,
  removePlayer,
  resetRooms,
  resume,
  roomByCode,
  setRoundLimit,
  tick,
} from "../src/server/rooms.ts";
import { startPublicServer, startServer } from "../src/server/index.ts";

describe("private rooms", { concurrency: 1 }, () => {
  after(() => resetRooms());

  it("offers a phone hotspot before virtual adapters", () => {
    const ranked = rankInterfaces({
      "vEthernet (WSL)": [{ address: "172.31.0.1", family: "IPv4", internal: false }],
      "Bluetooth Network Connection": [{ address: "169.254.8.2", family: "IPv4", internal: false }],
      "Wi-Fi": [{ address: "192.168.43.15", family: "IPv4", internal: false }],
      "Local Area Connection* 2": [{ address: "192.168.137.1", family: "IPv4", internal: false }],
    });
    assert.deepEqual(
      ranked.map((entry) => entry.address),
      ["192.168.137.1", "192.168.43.15"],
    );
    assert.equal(ranked[0]?.label, "This computer's hotspot");
    assert.equal(ranked[1]?.label, "Wi-Fi");
  });

  it("gives the host a 6-character code and lets others join", () => {
    resetRooms();
    const hosted = openRoom("Asha");
    assert.equal("error" in hosted, false);
    if ("error" in hosted) return;
    assert.match(hosted.room.code, /^[A-HJ-NP-Z2-9]{6}$/);
    for (const name of ["Vihaan", "Meera", "Dev"]) {
      const joined = enterRoom(hosted.room.code, name);
      assert.equal("error" in joined, false);
    }
    assert.equal(hosted.room.seats.length, 4);
    const outsider = enterRoom("ZZZZZZ", "Vihaan");
    assert.deepEqual(outsider, { error: "That room code doesn't exist." });
  });

  it("only the host can deal, and only once four players are seated", () => {
    resetRooms();
    const hosted = openRoom("Asha");
    if ("error" in hosted) return;
    const second = enterRoom(hosted.room.code, "Vihaan");
    if ("error" in second) return;
    assert.equal(deal(hosted.room, hosted.seat.token)?.error, "Need at least 4 players.");
    assert.equal(deal(hosted.room, second.seat.token, 0)?.error, "Only the host can deal.");
    enterRoom(hosted.room.code, "Meera");
    enterRoom(hosted.room.code, "Dev");
    assert.equal(deal(hosted.room, hosted.seat.token, 1_000), null);
    assert.equal(hosted.room.state?.players.length, 4);
    assert.equal(enterRoom(hosted.room.code, "Late") && "error" in enterRoom(hosted.room.code, "Late"), true);
  });

  it("sends each phone only its own cards", () => {
    resetRooms();
    const hosted = openRoom("Asha");
    if ("error" in hosted) return;
    const tokens = [hosted.seat.token];
    for (const name of ["Vihaan", "Meera", "Dev"]) {
      const joined = enterRoom(hosted.room.code, name);
      if ("error" in joined) return;
      tokens.push(joined.seat.token);
    }
    assert.equal(deal(hosted.room, tokens[0], 5_000), null);
    const state = hosted.room.state;
    assert.ok(state);
    const hidden = state.players[1].hand.map((card) => card.id);
    const yours = gameView(hosted.room, hosted.room.seats[0], 5_000);
    assert.ok(yours);
    const payload = JSON.stringify(yours);
    for (const id of hidden) assert.equal(payload.includes(id), false);
    assert.equal(yours.you.hand.length, 5);
    assert.equal(yours.opponents.every((player) => player.handSize === 5), true);
    assert.equal(new Set([...yours.you.hand, ...state.players.flatMap((player) => player.hand)]).size > 5, true);
    assert.equal(createDeck().length, 110);
  });

  it("keeps a disconnected seat and restores it with the same token", () => {
    resetRooms();
    const hosted = openRoom("Asha");
    if ("error" in hosted) return;
    for (const name of ["Vihaan", "Meera", "Dev"]) enterRoom(hosted.room.code, name);
    deal(hosted.room, hosted.seat.token, 2_000);
    hosted.room.seats[1].connected = false;
    const back = resume(hosted.room.code, hosted.room.seats[1].token);
    assert.equal("error" in back, false);
    if ("error" in back) return;
    assert.equal(back.seat.connected, true);
    assert.equal(gameView(hosted.room, back.seat, 2_000)?.you.name, "Vihaan");
  });

  it("runs a declare and the next round on the server", () => {
    resetRooms();
    const hosted = openRoom("Asha");
    if ("error" in hosted) return;
    for (const name of ["Vihaan", "Meera", "Dev"]) enterRoom(hosted.room.code, name);
    const now = 10_000;
    assert.equal(deal(hosted.room, hosted.seat.token, now), null);
    const state = hosted.room.state;
    assert.ok(state);
    const player = state.players[state.currentPlayerIndex];
    const card = player.hand.find((entry) => entry.rank !== "JOKER");
    assert.ok(card);
    const seatToken = hosted.room.seats[state.currentPlayerIndex].token;
    const played = discard(hosted.room, seatToken, [card.id], { type: "stock" }, now + 10);
    assert.equal(played, null);
    assert.equal(hosted.room.state?.faceUp?.cards.some((entry) => entry.id === card.id), true);
    const expired = (hosted.room.state?.turnExpiresAt ?? 0) + 1;
    assert.equal(tick(hosted.room, expired), true);
    assert.notEqual(hosted.room.state?.currentPlayerIndex, state.currentPlayerIndex);
    const declarer = hosted.room.state!;
    const actor = declarer.players[declarer.currentPlayerIndex];
    actor.hand = [{ id: "ace-test", rank: "A", suit: "hearts", points: 1 }];
    const declared = callDeclare(hosted.room, hosted.room.seats[declarer.currentPlayerIndex].token, expired + 10);
    assert.equal(declared, null);
    assert.equal(hosted.room.state?.phase, "round_end");
    assert.equal(advance(hosted.room, hosted.seat.token, expired + 20), null);
    assert.equal(hosted.room.state?.roundNumber, 2);
    const guest = hosted.room.seats.find((person) => person.id !== hosted.room.hostId);
    assert.ok(guest);
    assert.deepEqual(advance(hosted.room, guest.token, expired + 30), {
      error: "Only the host can deal the next round.",
    });
  });

  it("lets the host remove a seated player before the deal", () => {
    resetRooms();
    const hosted = openRoom("Asha");
    if ("error" in hosted) return;
    const guest = enterRoom(hosted.room.code, "Vihaan");
    if ("error" in guest) return;
    assert.deepEqual(removePlayer(hosted.room, guest.seat.token, hosted.seat.id), {
      error: "Only the host can remove a player.",
    });
    assert.deepEqual(removePlayer(hosted.room, hosted.seat.token, hosted.seat.id), {
      error: "The host stays at the table.",
    });
    assert.deepEqual(removePlayer(hosted.room, hosted.seat.token, guest.seat.id), { seat: guest.seat });
    assert.equal(hosted.room.seats.length, 1);
    const again = enterRoom(hosted.room.code, "Meera");
    if ("error" in again) return;
    assert.equal(again.seat.id, "s2");
    assert.equal(new Set(hosted.room.seats.map((person) => person.id)).size, 2);
    for (const name of ["Dev", "Kabir"]) enterRoom(hosted.room.code, name);
    assert.equal(deal(hosted.room, hosted.seat.token, 3_000), null);
    assert.deepEqual(removePlayer(hosted.room, hosted.seat.token, again.seat.id), {
      error: "The cards are already dealt.",
    });
  });

  it("lets the host choose how many rounds are played", () => {
    resetRooms();
    const hosted = openRoom("Asha");
    if ("error" in hosted) return;
    const guest = enterRoom(hosted.room.code, "Vihaan");
    if ("error" in guest) return;
    assert.deepEqual(setRoundLimit(hosted.room, guest.seat.token, 3), {
      error: "Only the host can set the rounds.",
    });
    assert.equal(setRoundLimit(hosted.room, hosted.seat.token, 2), null);
    assert.equal(hosted.room.roundLimit, 2);
    for (const name of ["Meera", "Dev"]) enterRoom(hosted.room.code, name);
    assert.equal(deal(hosted.room, hosted.seat.token, 5_000), null);
    assert.equal(hosted.room.state?.roundLimit, 2);
  });
});

describe("room socket", { concurrency: 1 }, () => {
  it("rejects a bad code and hides the other hands on the wire", async () => {
    resetRooms();
    const server = startServer(0);
    await new Promise<void>((resolve) => {
      if (server.sockets.address()) resolve();
      else server.sockets.once("listening", () => resolve());
    });
    const address = server.sockets.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const messages = (socket: WebSocket) =>
      new Promise<Record<string, unknown>>((resolve) => {
        socket.once("message", (data) => resolve(JSON.parse(String(data)) as Record<string, unknown>));
      });

    const host = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => host.once("open", resolve));
    const hosted = messages(host);
    host.send(JSON.stringify({ type: "create", name: "Asha" }));
    const created = await hosted;
    assert.equal(created.type, "lobby");
    assert.match(String(created.code), /^[A-HJ-NP-Z2-9]{6}$/);

    const stranger = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => stranger.once("open", resolve));
    const failed = messages(stranger);
    stranger.send(JSON.stringify({ type: "join", code: "NO-SUCH", name: "Vihaan" }));
    const rejected = await failed;
    assert.equal(rejected.type, "error");

    const guests = [];
    for (const name of ["Vihaan", "Meera", "Dev"]) {
      const guest = new WebSocket(`ws://127.0.0.1:${port}`);
      await new Promise((resolve) => guest.once("open", resolve));
      const reply = messages(guest);
      guest.send(JSON.stringify({ type: "join", code: created.code, name }));
      guests.push({ guest, reply });
    }
    await Promise.all(guests.map((guest) => guest.reply));
    const started = messages(host);
    host.send(JSON.stringify({ type: "start" }));
    const game = await started;
    assert.equal(game.type, "game");
    const view = game.view as { you: { hand: { id: string }[] }; opponents: { handSize: number }[] };
    const mine = new Set(view.you.hand.map((card) => card.id));
    const wire = JSON.stringify(game);
    const room = roomByCode(String(created.code));
    assert.ok(room?.state);
    for (const card of room.state.players[1].hand) {
      if (!mine.has(card.id)) assert.equal(wire.includes(card.id), false);
    }
    assert.equal(view.opponents.length, 3);

    host.close();
    for (const guest of guests) guest.guest.close();
    await server.close();
    resetRooms();
  });

  it("serves the page and the room socket on one link", async () => {
    resetRooms();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "declare-"));
    fs.writeFileSync(path.join(dir, "index.html"), "<p>DECLARE</p>");
    const server = startPublicServer(0, dir);
    await server.ready;
    const address = server.sockets.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const page = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(await page.text(), "<p>DECLARE</p>");

    const host = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((resolve) => host.once("open", resolve));
    const created = new Promise<Record<string, unknown>>((resolve) => {
      host.once("message", (data) => resolve(JSON.parse(String(data)) as Record<string, unknown>));
    });
    host.send(JSON.stringify({ type: "create", name: "Asha" }));
    const lobby = await created;
    assert.equal(lobby.type, "lobby");
    assert.match(String(lobby.code), /^[A-HJ-NP-Z2-9]{6}$/);
    host.close();
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
    resetRooms();
  });
});
