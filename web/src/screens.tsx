import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { RANKS, SUITS, type Card } from "@engine/cards.ts";
import type { Draw } from "@engine/game.ts";
import type { PlayerView } from "@engine/view.ts";
import { CardBack, CardFace } from "./cards.tsx";

function inSequence(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const rankA = a.rank === "JOKER" ? RANKS.length : RANKS.indexOf(a.rank);
    const rankB = b.rank === "JOKER" ? RANKS.length : RANKS.indexOf(b.rank);
    if (rankA !== rankB) return rankA - rankB;
    const suitA = a.suit ? SUITS.indexOf(a.suit) : SUITS.length;
    const suitB = b.suit ? SUITS.indexOf(b.suit) : SUITS.length;
    if (suitA !== suitB) return suitA - suitB;
    return a.id.localeCompare(b.id);
  });
}

function JoinQr({ value }: { value: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let current = true;
    void QRCode.toString(value, {
      type: "svg",
      margin: 1,
      color: { dark: "#1d1914", light: "#f7f1e4" },
    }).then((markup) => {
      if (current) setSvg(markup);
    });
    return () => {
      current = false;
    };
  }, [value]);
  return <div className="qr" aria-label={value} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function Gate({
  error,
  onHost,
  onJoin,
}: {
  error: string | null;
  onHost: (name: string) => void;
  onJoin: (name: string, code: string) => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState(() => {
    const fromLink = new URLSearchParams(window.location.search).get("code") ?? "";
    return fromLink.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  });
  return (
    <main className="sit">
      <p className="eyebrow">Private table</p>
      <h1>Declare</h1>
      <p className="lede">Everyone opens this same link. One player hosts a room and gets a 6-character code. Everyone else joins with that code.</p>
      <div className="names">
        <label>
          <span>Your name</span>
          <input value={name} maxLength={18} autoComplete="name" onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          <span>Room code</span>
          <input
            value={code}
            maxLength={6}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="6 characters"
            onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
          />
        </label>
      </div>
      {error && <p className="hint">{error}</p>}
      <div className="pair">
        <button type="button" className="gold" onClick={() => onHost(name)}>
          Host a room
        </button>
        <button type="button" className="join" onClick={() => onJoin(name, code)}>
          Join with code
        </button>
      </div>
    </main>
  );
}

export function Lobby({
  code,
  youId,
  hostId,
  players,
  addresses,
  roundLimit,
  error,
  onDeal,
  onRounds,
  onRemove,
  onBack,
}: {
  code: string;
  youId: string;
  hostId: string;
  players: { id: string; name: string; connected: boolean; host: boolean }[];
  addresses: { label: string; address: string }[];
  roundLimit: number;
  error: string | null;
  onDeal: () => void;
  onRounds: (count: number) => void;
  onRemove: (playerId: string) => void;
  onBack: () => void;
}) {
  const host = youId === hostId;
  const port = window.location.port || "5173";
  const loopback = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const links = addresses.map((entry) => ({
    ...entry,
    url: `http://${entry.address}:${port}/?code=${code}`,
  }));
  const shareUrl = loopback && links[0] ? links[0].url : `${window.location.origin}/?code=${code}`;
  useEffect(() => {
    if (typeof Notification === "undefined" || Notification.permission !== "default") return;
    void Notification.requestPermission();
  }, []);
  return (
    <main className="sit room">
      <button type="button" className="text" onClick={onBack}>
        Back
      </button>
      <p className="eyebrow">Give this code to the table</p>
      <h1 className="room-code">{code}</h1>
      <button
        type="button"
        className="text block"
        onClick={() => {
          void navigator.clipboard?.writeText(code);
        }}
      >
        Copy code
      </button>
      <ul className="roster">
        {players.map((player) => (
          <li key={player.id}>
            <span>{player.name}</span>
            <em>{player.host ? "Host" : player.connected ? "Joined" : "Offline"}</em>
            {host && !player.host ? (
              <button type="button" className="remove" onClick={() => onRemove(player.id)}>
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {host ? (
        <div className="stepper" aria-label="Number of rounds">
          <button type="button" disabled={roundLimit <= 1} onClick={() => onRounds(roundLimit - 1)}>
            −
          </button>
          <span>
            {roundLimit} {roundLimit === 1 ? "round" : "rounds"}
          </span>
          <button type="button" disabled={roundLimit >= 25} onClick={() => onRounds(roundLimit + 1)}>
            +
          </button>
        </div>
      ) : (
        <p className="quiet">
          The host set {roundLimit} {roundLimit === 1 ? "round" : "rounds"}.
        </p>
      )}
      <div className="share" style={{marginBottom: "10px"}}>
        <div>
          <p className="quiet">
            Everyone opens this link, then enters the code. The server deals the cards, runs the timer, and scores every round.
          </p>
          <button
            type="button"
            className="link"
            onClick={() => {
              void navigator.clipboard?.writeText(shareUrl);
            }}
          >
            <b>Same link</b>
            <span>{shareUrl}</span>
          </button>
          {loopback &&
            links.slice(1).map((entry) => (
              <button
                key={entry.address}
                type="button"
                className="link"
                onClick={() => {
                  void navigator.clipboard?.writeText(entry.url);
                }}
              >
                <b>{entry.label}</b>
                <span>{entry.url}</span>
              </button>
            ))}
        </div>
        <JoinQr value={shareUrl} />
      </div>
      {error && <p className="hint">{error}</p>}
      {host ? (
        <button type="button" className="gold" disabled={players.length < 2} onClick={onDeal}>
          {players.length < 2 ? `${players.length} seated · deal at 2` : `Deal to ${players.length}`}
        </button>
      ) : (
        <p className="quiet">Waiting for the host to deal. {players.length} seated.</p>
      )}
    </main>
  );
}

function seatStyle(index: number, count: number): { left: string; top: string } {
  const angle = count === 1 ? Math.PI / 2 : Math.PI - (Math.PI * index) / (count - 1);
  const left = 50 + Math.cos(angle) * 34;
  const top = 50 - Math.sin(angle) * 32;
  return { left: `${left}%`, top: `${top}%` };
}

export function Table({
  view,
  code,
  // notice,
  offline,
  onPlay,
  onDeclare,
}: {
  view: PlayerView;
  code: string;
  // notice: string | null;
  offline: string[];
  onPlay: (discardIds: string[], draw: Draw) => void;
  onDeclare: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [sequenced, setSequenced] = useState(false);
  const turnKey = `${view.roundNumber}:${view.currentPlayerId}`;
  const [seenTurn, setSeenTurn] = useState(turnKey);
  if (seenTurn !== turnKey) {
    setSeenTurn(turnKey);
    setSelected([]);
    setHint(null);
  }

  const yours = view.currentPlayerId === view.you.id;
  const others = view.opponents;
  const seconds = view.turnSecondsLeft ?? 0;
  const urgent = yours && seconds <= 5;
  const hand = sequenced ? inSequence(view.you.hand) : view.you.hand;
  const selectedCards = hand.filter((card) => selected.includes(card.id));
  const ownDiscard = view.faceUp?.playerId === view.you.id;
  const waitingFor = others.find((player) => player.id === view.currentPlayerId)?.name;
  const [turnCall, setTurnCall] = useState(false);

  useEffect(() => {
    if (!yours) {
      setTurnCall(false);
      return;
    }
    setTurnCall(true);
    const timer = window.setTimeout(() => setTurnCall(false), 2400);
    try {
      navigator.vibrate?.([70, 40, 90]);
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification("Your turn", { body: "It's your turn to play.", tag: "declare-turn" });
      }
    } catch {
      // The banner on the table still announces the turn.
    }
    return () => window.clearTimeout(timer);
  }, [turnKey, yours]);

  function tap(card: Card) {
    if (card.rank === "JOKER") {
      setHint("Jokers stay in your hand.");
      return;
    }
    setHint(null);
    setSelected((current) => {
      if (current.includes(card.id)) return current.filter((id) => id !== card.id);
      const held = view.you.hand.filter((entry) => current.includes(entry.id));
      if (held.some((entry) => entry.rank !== card.rank)) return [card.id];
      return [...current, card.id];
    });
  }

  function drawStock() {
    if (!yours) return;
    if (selectedCards.length === 0) {
      setHint("Choose at least one card to discard.");
      return;
    }
    if (!view.canDrawStock) {
      setHint("The stock is empty. Take a face-up card.");
      return;
    }
    onPlay(selected, { type: "stock" });
  }

  function drawDiscard(cardId: string) {
    if (!yours) return;
    if (selectedCards.length === 0) {
      setHint("Choose at least one card to discard.");
      return;
    }
    if (!view.faceUp || ownDiscard) {
      setHint("You can't take your own discard.");
      return;
    }
    onPlay(selected, { type: "discard", cardId });
  }

  return (
    <main className="table">
      {turnCall && (
        <p className="turn-call" role="status">
          Your turn
        </p>
      )}
      <header className="topbar">
        <div>
          <p className="eyebrow">Round {view.roundNumber} of {view.roundLimit} · {code}</p>
          <h1>Declare</h1>
        </div>
        <div className={`timer${urgent ? " urgent" : ""}`} aria-live="polite">
          <span>{seconds}</span>
          <small>sec</small>
        </div>
      </header>

      <div className="scores" aria-label="Scores">
        {view.cumulative.map((player) => (
          <span key={player.id} className={player.id === view.currentPlayerId ? "you-chip" : ""}>
            <i style={{ backgroundColor: "#e0c48a" }} />
            {player.name}
            <b>{player.score}</b>
          </span>
        ))}
      </div>

      <section className={`felt${others.length > 6 ? " crowded" : ""}`} aria-label="Table">
        <div style={{ display: "flex" , justifyContent: "space-around" , width: "100%" }}>
        {others.map((player, index) => (
          <article
            key={player.id}
            className={`seat${player.id === view.currentPlayerId ? " live" : ""}`}
            style={seatStyle(index, others.length)}
          >
            <CardBack count={player.handSize} name={player.name} />
            <strong>{player.name}</strong>
            <em>{offline.includes(player.id) ? "Offline" : `${player.handSize} cards`}</em>
          </article>
        ))}
        </div>

        <div className="piles">
          <div className={`pile${yours ? " ready" : ""}`}>
            <CardBack className="cardDeal" onClick={yours ? drawStock : undefined} label="Draw from the stock" />
            <span className="stockcount">Stock {view.stockCount}</span>
          </div>
          <div className={`pile discard${yours && view.faceUp && !ownDiscard ? " ready" : ""}`}>
            {view.faceUp && view.faceUp.cards.length > 0 ? (
              <div className="fan">
                {view.faceUp.cards.map((card) => (
                  <CardFace
                    key={card.id}
                    card={card}
                    onClick={yours ? () => drawDiscard(card.id) : undefined}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-discard">Empty</div>
            )}
            <span className="stockcount">{view.faceUp ? `From ${view.faceUp.playerName}` : "Discard"}</span>
          </div>
        </div>
      </section>

      <section className="dock">
        {/* {notice && <p className="notice">{notice}</p>} */}
        <>
            <div className="dock-head">
              <div>
                <strong>{view.you.name}</strong>
                <span>{yours ? `Your turn · hand ${view.you.total}. Tap the stock or one discard.` : `Waiting for ${waitingFor ?? "the next player"} · hand ${view.you.total}`}</span>
              </div>
            </div>
            {hint && <p className="hint">{hint}</p>}
            <div className="play">
            <div className="hand" key={turnKey}>
              {hand.map((card, index) => (
                <CardFace
                  className="cardDeal"
                  key={card.id}
                  card={card}
                  selected={selected.includes(card.id)}
                  delay={index * 45}
                  onClick={yours ? () => tap(card) : undefined}
                />
              ))}
            </div>
            <div className="actions">
              <button
                type="button"
                className="sequence"
                onClick={() => setSequenced(true)}
                aria-label="Set the cards in sequence"
              >
                Sequence
              </button>
              <button
                type="button"
                className={`declare${view.youMayDeclare ? " ready" : ""}`}
                disabled={!view.youMayDeclare}
                onClick={onDeclare}
              >
                Declare
              </button>
            </div>
            </div>
        </>
      </section>
    </main>
  );
}

export function RoundEnd({
  view,
  step,
  isHost,
  onBoard,
  onContinue,
}: {
  view: PlayerView;
  step: "reveal" | "board";
  isHost: boolean;
  onBoard: () => void;
  onContinue: () => void;
}) {
  const round = view.rounds[view.rounds.length - 1];
  const name = (id: string) => view.cumulative.find((player) => player.id === id)?.name ?? id;
  const nextName = name(round.nextStarterId);

  if (step === "board") {
    const rows = view.cumulative
      .map((player) => ({
        player,
        roundScore: round.scores.find((score) => score.playerId === player.id)?.roundScore ?? 0,
      }))
      .sort((a, b) => a.player.score - b.player.score || a.roundScore - b.roundScore);

    return (
      <main className="sheet">
        <p className="eyebrow">After round {round.roundNumber}</p>
        <h1>Scores</h1>
        <ol className="board">
          {rows.map(({ player, roundScore }) => (
            <li key={player.id}>
              <span>{player.name}</span>
              <span className="round-score">+{roundScore}</span>
              <b>{player.score}</b>
            </li>
          ))}
        </ol>
        {view.phase === "match_end" ? (
          <p className="quiet">{view.roundLimit} {view.roundLimit === 1 ? "round is" : "rounds are"} complete. Lowest total wins.</p>
        ) : (
          <p className="quiet">{nextName} leads the next round.</p>
        )}
        {view.phase === "match_end" ? (
          <button type="button" className="gold" onClick={onContinue}>
            Final results
          </button>
        ) : isHost ? (
          <button type="button" className="gold" onClick={onContinue}>
            Deal the next round
          </button>
        ) : (
          <p className="quiet">Waiting for the host to deal the next round.</p>
        )}
      </main>
    );
  }

  return (
    <main className="sheet reveal">
      <p className="eyebrow">{round.automatic ? "Automatic declare" : "Declared"}</p>
      <h1>{round.explanation}</h1>
      <ul className="revealed">
        {round.scores.map((score, index) => {
          const cut = round.cutters.includes(score.playerId);
          const declarer = score.playerId === round.declarerId;
          return (
            <li
              key={score.playerId}
              className={[declarer ? "declarer" : "", cut ? "cut" : ""].filter(Boolean).join(" ") || undefined}
              style={{ animationDelay: `${index * 70}ms` }}
            >
              <div className="who">
                <strong>{name(score.playerId)}</strong>
                {declarer && <em>Declarer</em>}
                {cut && <em className="cut">Cut</em>}
                <span>
                  {score.total} in hand · {score.roundScore} this round
                </span>
              </div>
              <div className="fan mini">
                {score.hand.map((card) => (
                  <CardFace key={card.id} card={card} />
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <button type="button" className="gold" onClick={onBoard}>
        Scoreboard
      </button>
    </main>
  );
}

export function FinalTable({
  view,
  isHost,
  onAgain,
  onLeave,
}: {
  view: PlayerView;
  isHost: boolean;
  onAgain: () => void;
  onLeave: () => void;
}) {
  const rankings = view.rankings ?? [];
  const winners = rankings.filter((row) => row.rank === 1);

  return (
    <main className="sheet final">
      <p className="eyebrow">{view.roundLimit} {view.roundLimit === 1 ? "round" : "rounds"}</p>
      <h1>{winners.map((row) => row.name).join(" and ")}</h1>
      <p className="lede">{winners.length > 1 ? "Share the win." : "Wins the table."}</p>
      <ol className="board">
        {rankings.map((row) => (
          <li key={row.playerId}>
            <span>
              {row.rank}. {row.name}
            </span>
            <b>{row.cumulativeScore}</b>
          </li>
        ))}
      </ol>
      <div className="grid-wrap">
        <table>
          <thead>
            <tr>
              <th>Player</th>
              {view.rounds.map((round) => (
                <th key={round.roundNumber}>{round.roundNumber}</th>
              ))}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {view.cumulative.map((player) => (
              <tr key={player.id}>
                <th>{player.name}</th>
                {view.rounds.map((round) => (
                  <td key={round.roundNumber}>
                    {round.scores.find((score) => score.playerId === player.id)?.roundScore ?? ""}
                  </td>
                ))}
                <td>{player.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="quiet">Each column is that round’s score. The lowest total wins.</p>
      {isHost && (
        <button type="button" className="gold" onClick={onAgain}>
          Play again
        </button>
      )}
      <button type="button" className="text block" onClick={onLeave}>
        New table
      </button>
    </main>
  );
}
