import os from "node:os";
import { formatCard } from "../engine/cards.ts";
import {
  MAX_PLAYERS,
  MAX_ROUNDS,
  MIN_PLAYERS,
  MIN_ROUNDS,
  createMatch,
  dealNextRound,
  declare,
  play,
  timeout,
  type Draw,
  type GameError,
  type GameState,
} from "../engine/game.ts";
import { mulberry32, type Rng } from "../engine/rng.ts";
import { viewFor, type PlayerView } from "../engine/view.ts";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const ERROR_COPY: Record<GameError, string> = {
  not_your_turn: "Wait for your turn.",
  round_not_in_play: "This round is already over.",
  turn_expired: "That turn already ended.",
  turn_not_expired: "The timer is still running.",
  hand_above_declare_limit: "You can declare only at 10 or less.",
  discard_empty: "Choose at least one card.",
  card_not_in_hand: "Those cards are not in your hand.",
  joker_cannot_be_discarded: "Jokers stay in your hand.",
  mixed_rank_discard: "Only matching ranks can be discarded together.",
  no_discard_to_draw: "There is no card to take from the discard.",
  cannot_draw_own_discard: "You can't take back your own discard.",
  discard_card_unavailable: "That card is not on top of the discard.",
  stock_empty: "The stock is empty. Take a face-up card.",
  round_still_active: "The round is still going.",
  match_over: "The match is over.",
};

export interface Seat {
  id: string;
  name: string;
  token: string;
  connected: boolean;
}

export interface Room {
  code: string;
  hostId: string;
  seats: Seat[];
  state: GameState | null;
  rng: Rng;
  notice: string | null;
  lastTimerSecond: number | null;
  shareKey: string | null;
  roundLimit: number;
}

export interface JoinAddress {
  label: string;
  address: string;
}

export interface LobbyView {
  code: string;
  hostId: string;
  youId: string;
  token: string;
  players: { id: string; name: string; connected: boolean; host: boolean }[];
  addresses: JoinAddress[];
  roundLimit: number;
}

const rooms = new Map<string, Room>();

interface Nic {
  address: string;
  family: string | number;
  internal: boolean;
}

const HIDDEN_ADAPTER = /vethernet|hyper-v|wsl|docker|vmware|virtualbox|vboxnet|bluetooth|npcap|tailscale|zerotier|loopback|isatap|teredo|pseudo-interface/i;

function isIpv4(family: string | number): boolean {
  return family === "IPv4" || family === 4;
}

function addressScore(name: string, address: string): number {
  let score = 0;
  if (address === "192.168.137.1" || /wi-?fi direct|mobile hotspot/i.test(name)) score += 100;
  if (/wi-?fi|wlan|wireless/i.test(name) && !/direct/i.test(name)) score += 80;
  if (/ethernet|local area connection/i.test(name)) score += 40;
  if (address.startsWith("192.168.")) score += 20;
  else if (address.startsWith("10.")) score += 12;
  else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) score += 8;
  if (address.endsWith(".1")) score += 5;
  return score;
}

export function labelForJoin(name: string, address: string): string {
  if (address === "192.168.137.1" || /wi-?fi direct|mobile hotspot/i.test(name)) return "This computer's hotspot";
  if (/^192\.168\.(42|43|44)\.1$/.test(address)) return "Phone hotspot";
  if (/iphone|apple mobile device/i.test(name)) return "Phone cable";
  if (/wi-?fi|wlan|wireless/i.test(name)) return "Wi-Fi";
  return "Network";
}

export function rankInterfaces(interfaces: Record<string, Nic[] | undefined>): JoinAddress[] {
  const found: { label: string; address: string; score: number }[] = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    if (HIDDEN_ADAPTER.test(name)) continue;
    for (const entry of entries ?? []) {
      if (!isIpv4(entry.family) || entry.internal) continue;
      if (entry.address.startsWith("169.254.") || entry.address === "0.0.0.0") continue;
      found.push({ label: labelForJoin(name, entry.address), address: entry.address, score: addressScore(name, entry.address) });
    }
  }
  found.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
  const seen = new Set<string>();
  return found.flatMap((entry) => {
    if (seen.has(entry.address)) return [];
    seen.add(entry.address);
    return [{ label: entry.label, address: entry.address }];
  });
}

export function lanAddresses(): JoinAddress[] {
  return rankInterfaces(os.networkInterfaces());
}

function token(): string {
  return Array.from({ length: 24 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
}

export function createRoomCode(): string {
  let code = "";
  do {
    code = Array.from({ length: 6 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function cleanName(name: string): string | null {
  const trimmed = name.trim().slice(0, 18);
  return trimmed.length > 0 ? trimmed : null;
}

function seat(room: Room, auth: string): Seat | undefined {
  return room.seats.find((candidate) => candidate.token === auth);
}

function playerId(room: Room, person: Seat): string {
  return `p${room.seats.indexOf(person) + 1}`;
}

function nextSeatId(room: Room): string {
  const used = new Set(room.seats.map((candidate) => candidate.id));
  let n = 1;
  while (used.has(`s${n}`)) n += 1;
  return `s${n}`;
}

export function lobbyFor(room: Room, person: Seat): LobbyView {
  return {
    code: room.code,
    hostId: room.hostId,
    youId: person.id,
    token: person.token,
    players: room.seats.map((candidate) => ({
      id: candidate.id,
      name: candidate.name,
      connected: candidate.connected,
      host: candidate.id === room.hostId,
    })),
    addresses: lanAddresses(),
    roundLimit: room.roundLimit,
  };
}

export function openRoom(name: string): { room: Room; seat: Seat } | { error: string } {
  const cleaned = cleanName(name);
  if (!cleaned) return { error: "Enter your name." };
  const room: Room = {
    code: createRoomCode(),
    hostId: "",
    seats: [],
    state: null,
    rng: mulberry32(Math.floor(Math.random() * 0x7fffffff)),
    notice: null,
    lastTimerSecond: null,
    shareKey: null,
    roundLimit: 7,
  };
  const host: Seat = { id: "s1", name: cleaned, token: token(), connected: true };
  room.hostId = host.id;
  room.seats.push(host);
  rooms.set(room.code, room);
  return { room, seat: host };
}

export function enterRoom(code: string, name: string): { room: Room; seat: Seat } | { error: string } {
  const room = rooms.get(code.trim().toUpperCase());
  if (!room) return { error: "That room code doesn't exist." };
  if (room.state) return { error: "This room has already started." };
  if (room.seats.length >= MAX_PLAYERS) return { error: "The table is full." };
  const cleaned = cleanName(name);
  if (!cleaned) return { error: "Enter your name." };
  const person: Seat = { id: nextSeatId(room), name: cleaned, token: token(), connected: true };
  room.seats.push(person);
  return { room, seat: person };
}

export function resume(code: string, auth: string): { room: Room; seat: Seat } | { error: string } {
  const room = rooms.get(code.trim().toUpperCase());
  if (!room) return { error: "That room is no longer open." };
  const person = room.seats.find((candidate) => candidate.token === auth);
  if (!person) return { error: "This phone is not seated at that table." };
  person.connected = true;
  return { room, seat: person };
}

export function markDisconnected(code: string, auth: string): void {
  const room = rooms.get(code);
  const person = room && seat(room, auth);
  if (!room || !person) return;
  person.connected = false;
  if (room.state || room.seats.some((candidate) => candidate.connected)) return;
  const snapshot = room;
  setTimeout(() => {
    if (rooms.get(code) !== snapshot || snapshot.state) return;
    if (snapshot.seats.every((candidate) => !candidate.connected)) rooms.delete(code);
  }, 5000);
}

export function roomByCode(code: string): Room | undefined {
  return rooms.get(code);
}

export function gameView(room: Room, person: Seat, now = Date.now()): PlayerView | null {
  if (!room.state) return null;
  return viewFor(room.state, playerId(room, person), now);
}

export function deal(room: Room, auth: string, now = Date.now()): { error: string } | null {
  const person = seat(room, auth);
  if (!person) return { error: "You are not at this table." };
  if (person.id !== room.hostId) return { error: "Only the host can deal." };
  if (room.state) return { error: "The cards are already dealt." };
  if (room.seats.length < MIN_PLAYERS) return { error: `Need at least ${MIN_PLAYERS} players.` };
  room.state = createMatch(room.seats.map((candidate) => candidate.name), room.rng, now, room.roundLimit);
  room.notice = "Cards dealt.";
  room.lastTimerSecond = null;
  return null;
}

export function discard(room: Room, auth: string, discardIds: string[], draw: Draw, now = Date.now()): { error: string } | null {
  const person = seat(room, auth);
  if (!person || !room.state) return { error: "You are not in a hand." };
  const result = play(room.state, playerId(room, person), discardIds, draw, room.rng, now);
  if (!result.ok) return { error: ERROR_COPY[result.error] };
  const ranks = discardIds
    .map((id) => person && room.state && findCardRank(room.state, id))
    .filter((rank): rank is string => Boolean(rank));
  room.state = result.state;
  room.notice = `${person.name} discarded ${ranks.join(" ") || "a card"}.`;
  room.lastTimerSecond = null;
  return null;
}

function findCardRank(state: GameState, id: string): string | null {
  const piles = [
    ...state.players.flatMap((player) => player.hand),
    ...state.stock,
    ...state.buried,
    ...(state.faceUp?.cards ?? []),
    ...(state.rounds.at(-1)?.scores.flatMap((score) => score.hand) ?? []),
  ];
  const card = piles.find((candidate) => candidate.id === id);
  return card ? formatCard(card) : null;
}

export function callDeclare(room: Room, auth: string, now = Date.now()): { error: string } | null {
  const person = seat(room, auth);
  if (!person || !room.state) return { error: "You are not in a hand." };
  const result = declare(room.state, playerId(room, person), room.rng, now);
  if (!result.ok) return { error: ERROR_COPY[result.error] };
  room.state = result.state;
  room.notice = null;
  room.lastTimerSecond = null;
  return null;
}

export function removePlayer(room: Room, auth: string, playerId: string): { error: string } | { seat: Seat } {
  const person = seat(room, auth);
  if (!person) return { error: "You are not at this table." };
  if (person.id !== room.hostId) return { error: "Only the host can remove a player." };
  if (room.state) return { error: "The cards are already dealt." };
  if (playerId === room.hostId) return { error: "The host stays at the table." };
  const index = room.seats.findIndex((candidate) => candidate.id === playerId);
  if (index < 0) return { error: "That player is not at this table." };
  const [removed] = room.seats.splice(index, 1);
  return { seat: removed };
}

export function setRoundLimit(room: Room, auth: string, count: number): { error: string } | null {
  const person = seat(room, auth);
  if (!person) return { error: "You are not at this table." };
  if (person.id !== room.hostId) return { error: "Only the host can set the rounds." };
  if (room.state) return { error: "The cards are already dealt." };
  if (!Number.isInteger(count) || count < MIN_ROUNDS || count > MAX_ROUNDS) {
    return { error: `Choose ${MIN_ROUNDS} to ${MAX_ROUNDS} rounds.` };
  }
  room.roundLimit = count;
  return null;
}

export function advance(room: Room, auth: string, now = Date.now()): { error: string } | null {
  const person = seat(room, auth);
  if (!person || !room.state) return { error: "You are not at this table." };
  if (person.id !== room.hostId) return { error: "Only the host can deal the next round." };
  if (room.state.phase === "match_end") return { error: "The match is over." };
  const result = dealNextRound(room.state, room.rng, now);
  if (!result.ok) return { error: ERROR_COPY[result.error] };
  room.state = result.state;
  room.notice = "Next round dealt.";
  room.lastTimerSecond = null;
  return null;
}

export function playAgain(room: Room, auth: string, now = Date.now()): { error: string } | null {
  const person = seat(room, auth);
  if (!person) return { error: "You are not at this table." };
  const connected = room.seats.filter((candidate) => candidate.connected);
  if (connected.length < MIN_PLAYERS) return { error: `Need at least ${MIN_PLAYERS} connected players.` };
  if (person.id !== room.hostId) return { error: "Only the host can deal again." };
  room.seats = connected;
  room.hostId = connected[0].id;
  room.state = createMatch(connected.map((candidate) => candidate.name), room.rng, now, room.roundLimit);
  room.notice = "New match dealt.";
  room.lastTimerSecond = null;
  return null;
}

export function tick(room: Room, now = Date.now()): boolean {
  const state = room.state;
  if (!state || state.phase !== "playing" || state.turnExpiresAt == null) return false;
  if (now < state.turnExpiresAt) {
    const second = Math.ceil((state.turnExpiresAt - now) / 1000);
    if (second !== room.lastTimerSecond) {
      room.lastTimerSecond = second;
      return true;
    }
    return false;
  }
  const current = state.players[state.currentPlayerIndex];
  const result = timeout(state, current.id, room.rng, now);
  if (!result.ok) return false;
  room.state = result.state;
  room.notice = `${current.name}'s turn timed out. Their hand stayed the same.`;
  room.lastTimerSecond = null;
  return true;
}

export function listRooms(): Room[] {
  return [...rooms.values()];
}

export function resetRooms(): void {
  rooms.clear();
}
