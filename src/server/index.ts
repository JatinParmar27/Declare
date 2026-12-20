import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import type { Draw } from "../engine/game.ts";
import {
  advance,
  callDeclare,
  deal,
  discard,
  enterRoom,
  lanAddresses,
  listRooms,
  lobbyFor,
  markDisconnected,
  openRoom,
  playAgain,
  removePlayer,
  resume,
  roomByCode,
  setRoundLimit,
  tick,
  gameView,
  type Room,
} from "./rooms.ts";

interface ClientMessage {
  type?: string;
  name?: string;
  code?: string;
  token?: string;
  discardIds?: string[];
  draw?: Draw;
  count?: number;
  playerId?: string;
}

const sockets = new Map<string, WebSocket>();

function send(socket: WebSocket, payload: unknown): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(payload));
}

function push(room: Room): void {
  const now = Date.now();
  for (const person of room.seats) {
    const socket = sockets.get(person.token);
    if (!socket) continue;
    if (!room.state) {
      send(socket, { type: "lobby", ...lobbyFor(room, person) });
      continue;
    }
    send(socket, {
      type: "game",
      token: person.token,
      code: room.code,
      hostId: room.hostId,
      youId: person.id,
      notice: room.notice,
      view: gameView(room, person, now),
      presence: room.seats.map((candidate) => ({
        id: `p${room.seats.indexOf(candidate) + 1}`,
        connected: candidate.connected,
      })),
    });
  }
}

function bind(socket: WebSocket, room: Room, auth: string): { code: string; token: string } {
  const previous = sockets.get(auth);
  if (previous && previous !== socket) previous.close();
  sockets.set(auth, socket);
  return { code: room.code, token: auth };
}

function readDraw(value: Draw | undefined): Draw | null {
  if (value?.type === "stock") return { type: "stock" };
  if (value?.type === "discard" && typeof value.cardId === "string") return { type: "discard", cardId: value.cardId };
  return null;
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".json": "application/json",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function servePage(root: string, req: http.IncomingMessage, res: http.ServerResponse): void {
  const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname);
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const file = path.resolve(root, relative);
  const inside = file === root || file.startsWith(root + path.sep);
  if (!inside) {
    res.writeHead(403);
    res.end();
    return;
  }
  fs.readFile(file, (error, body) => {
    if (!error) {
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
      res.end(body);
      return;
    }
    if (path.extname(relative)) {
      res.writeHead(404);
      res.end();
      return;
    }
    fs.readFile(path.join(root, "index.html"), (fallbackError, html) => {
      if (fallbackError) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
    });
  });
}

function watch(wss: WebSocketServer): ReturnType<typeof setInterval> {
  const timer = setInterval(() => {
    for (const room of listRooms()) {
      if (!room.state) {
        const key = lanAddresses().map((entry) => `${entry.label}:${entry.address}`).join("|");
        if (room.shareKey !== key) {
          room.shareKey = key;
          push(room);
        }
        continue;
      }
      if (tick(room)) push(room);
    }
  }, 250);

  wss.on("connection", (socket) => {
    let auth: { code: string; token: string } | null = null;
    const fail = (message: string) => send(socket, { type: "error", message });

    socket.on("message", (raw) => {
      let message: ClientMessage;
      try {
        message = JSON.parse(String(raw)) as ClientMessage;
      } catch {
        return;
      }

      if (message.type === "create") {
        const opened = openRoom(message.name ?? "");
        if ("error" in opened) return fail(opened.error);
        auth = bind(socket, opened.room, opened.seat.token);
        push(opened.room);
        return;
      }
      if (message.type === "join") {
        const entered = enterRoom(message.code ?? "", message.name ?? "");
        if ("error" in entered) return fail(entered.error);
        auth = bind(socket, entered.room, entered.seat.token);
        push(entered.room);
        return;
      }
      if (message.type === "reconnect") {
        const resumed = resume(message.code ?? "", message.token ?? "");
        if ("error" in resumed) return fail(resumed.error);
        auth = bind(socket, resumed.room, resumed.seat.token);
        push(resumed.room);
        return;
      }

      if (!auth) return fail("Join a room first.");
      const room = roomByCode(auth.code);
      if (!room) return fail("That room is no longer open.");

      if (message.type === "rounds") {
        const error = setRoundLimit(room, auth.token, Number(message.count));
        if (error) return fail(error.error);
        push(room);
        return;
      }
      if (message.type === "remove") {
        const removed = removePlayer(room, auth.token, typeof message.playerId === "string" ? message.playerId : "");
        if ("error" in removed) return fail(removed.error);
        const target = sockets.get(removed.seat.token);
        if (target) {
          sockets.delete(removed.seat.token);
          send(target, { type: "removed", message: "The host removed you from the table." });
          target.close();
        }
        push(room);
        return;
      }
      if (message.type === "start") {
        const error = deal(room, auth.token);
        if (error) return fail(error.error);
        push(room);
        return;
      }
      if (message.type === "play") {
        const draw = readDraw(message.draw);
        const ids = Array.isArray(message.discardIds) ? message.discardIds.filter((id) => typeof id === "string") : [];
        if (!draw) return fail("Choose the stock or a face-up card.");
        const error = discard(room, auth.token, ids, draw);
        if (error) return fail(error.error);
        push(room);
        return;
      }
      if (message.type === "declare") {
        const error = callDeclare(room, auth.token);
        if (error) return fail(error.error);
        push(room);
        return;
      }
      if (message.type === "continue") {
        const error = advance(room, auth.token);
        if (error) return fail(error.error);
        push(room);
        return;
      }
      if (message.type === "again") {
        const error = playAgain(room, auth.token);
        if (error) return fail(error.error);
        push(room);
      }
    });

    socket.on("close", () => {
      if (!auth) return;
      if (sockets.get(auth.token) !== socket) return;
      sockets.delete(auth.token);
      markDisconnected(auth.code, auth.token);
      const room = roomByCode(auth.code);
      if (room) push(room);
    });
  });

  return timer;
}

export function startServer(port: number) {
  const wss = new WebSocketServer({ port });
  const timer = watch(wss);
  return {
    sockets: wss,
    close() {
      clearInterval(timer);
      for (const client of wss.clients) client.close();
      return new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}

export function startPublicServer(port: number, staticDir: string) {
  const root = path.resolve(staticDir);
  const site = http.createServer((req, res) => {
    if (req.url?.startsWith("/ws")) {
      res.writeHead(426);
      res.end();
      return;
    }
    servePage(root, req, res);
  });
  const wss = new WebSocketServer({ server: site, path: "/ws" });
  const timer = watch(wss);
  const ready = new Promise<void>((resolve) => site.once("listening", () => resolve()));
  site.listen(port, "0.0.0.0");
  return {
    sockets: wss,
    ready,
    close() {
      clearInterval(timer);
      for (const client of wss.clients) client.close();
      return new Promise<void>((resolve) => site.close(() => resolve()));
    },
  };
}

const launchedDirectly = process.argv[1] != null && import.meta.url === pathToFileURL(process.argv[1]).href;
if (launchedDirectly) {
  const publicSite = process.argv.includes("--public");
  const port = Number(process.env.PORT ?? (publicSite ? 8080 : 8787));
  if (publicSite) {
    const dist = path.resolve("web/dist");
    startPublicServer(port, dist);
    console.log(`DECLARE is one link: http://0.0.0.0:${port}`);
    console.log("Everyone opens that link. One player hosts a room. The others join with the 6-character code.");
  } else {
    startServer(port);
    const share = lanAddresses();
    console.log(`DECLARE room server on ws://0.0.0.0:${port}`);
    for (const entry of share) console.log(`  ${entry.label}: http://${entry.address}:5173`);
  }
}
