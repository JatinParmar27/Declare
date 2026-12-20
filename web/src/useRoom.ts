import { useEffect, useRef, useState } from "react";
import type { Draw } from "@engine/game.ts";
import type { PlayerView } from "@engine/view.ts";

const TOKEN = "declare.token";
const CODE = "declare.code";

export interface LobbySeat {
  id: string;
  name: string;
  connected: boolean;
  host: boolean;
}

export interface LobbyState {
  code: string;
  hostId: string;
  youId: string;
  token: string;
  players: LobbySeat[];
  addresses: { label: string; address: string }[];
  roundLimit: number;
}

type EndStep = "reveal" | "board" | "final";

interface GameMessage {
  type: "game";
  token: string;
  code: string;
  hostId: string;
  youId: string;
  notice: string | null;
  view: PlayerView;
  presence: { id: string; connected: boolean }[];
}

function socketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  return `${protocol}://${window.location.host}/ws`;
}

export function useRoom() {
  const socket = useRef<WebSocket | null>(null);
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [view, setView] = useState<PlayerView | null>(null);
  const [hostId, setHostId] = useState<string | null>(null);
  const [youId, setYouId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [offline, setOffline] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<EndStep>("reveal");
  const signature = useRef("");

  function remember(nextCode: string, token: string) {
    sessionStorage.setItem(CODE, nextCode);
    sessionStorage.setItem(TOKEN, token);
  }

  function apply(
    message:
      | (LobbyState & { type: "lobby" })
      | GameMessage
      | { type: "error"; message: string }
      | { type: "removed"; message: string },
  ) {
    if (message.type === "removed") {
      sessionStorage.removeItem(TOKEN);
      sessionStorage.removeItem(CODE);
      const current = socket.current;
      socket.current = null;
      current?.close();
      setLobby(null);
      setView(null);
      setHostId(null);
      setYouId(null);
      setNotice(null);
      setError(message.message);
      return;
    }
    if (message.type === "error") {
      setError(message.message);
      setNotice(message.message);
      return;
    }
    if (message.type === "lobby") {
      setError(null);
      setLobby(message);
      setView(null);
      setHostId(message.hostId);
      setYouId(message.youId);
      setCode(message.code);
      remember(message.code, message.token);
      return;
    }
    setError(null);
    setLobby(null);
    setView(message.view);
    setHostId(message.hostId);
    setYouId(message.youId);
    setCode(message.code);
    setNotice(message.notice);
    setOffline(message.presence.filter((person) => !person.connected).map((person) => person.id));
    remember(message.code, message.token);
    const mark = `${message.view.phase}:${message.view.rounds.length}`;
    if (signature.current !== mark) {
      signature.current = mark;
      if (message.view.phase !== "playing") setStep("reveal");
    }
  }

  function open(first: object) {
    socket.current?.close();
    const next = new WebSocket(socketUrl());
    socket.current = next;
    next.onopen = () => next.send(JSON.stringify(first));
    next.onmessage = (event) => {
      apply(
        JSON.parse(String(event.data)) as
          | (LobbyState & { type: "lobby" })
          | GameMessage
          | { type: "error"; message: string }
          | { type: "removed"; message: string },
      );
    };
    next.onclose = () => {
      if (socket.current === next) setError((current) => current ?? "Connection closed. Reopen the room from this phone.");
    };
  }

  function send(payload: object) {
    const current = socket.current;
    if (!current || current.readyState !== WebSocket.OPEN) {
      setError("Reconnecting…");
      return;
    }
    current.send(JSON.stringify(payload));
  }

  useEffect(() => {
    const token = sessionStorage.getItem(TOKEN);
    const saved = sessionStorage.getItem(CODE);
    if (token && saved) open({ type: "reconnect", token, code: saved });
    return () => socket.current?.close();
    // Reconnect once when the phone opens the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    lobby,
    view,
    hostId,
    code,
    notice,
    offline,
    error,
    step,
    isHost: hostId != null && hostId === youId,
    host(name: string) {
      setError(null);
      open({ type: "create", name });
    },
    join(name: string, roomCode: string) {
      setError(null);
      open({ type: "join", name, code: roomCode });
    },
    deal() {
      send({ type: "start" });
    },
    setRounds(count: number) {
      send({ type: "rounds", count });
    },
    remove(playerId: string) {
      send({ type: "remove", playerId });
    },
    play(discardIds: string[], draw: Draw) {
      send({ type: "play", discardIds, draw });
    },
    declare() {
      send({ type: "declare" });
    },
    showBoard() {
      setStep("board");
    },
    continueMatch() {
      if (view?.phase === "match_end") {
        setStep("final");
        return;
      }
      send({ type: "continue" });
    },
    again() {
      send({ type: "again" });
    },
    leave() {
      sessionStorage.removeItem(TOKEN);
      sessionStorage.removeItem(CODE);
      const current = socket.current;
      socket.current = null;
      current?.close();
      setLobby(null);
      setView(null);
      setHostId(null);
      setYouId(null);
      setError(null);
    },
  };
}
