import type { Card, Suit } from "@engine/cards.ts";

const SUIT: Record<Suit, string> = {
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
  spades: "♠",
};

export function cardLabel(card: Card): string {
  if (card.rank === "JOKER" || card.suit == null) return "Joker";
  const suitName = { hearts: "hearts", diamonds: "diamonds", clubs: "clubs", spades: "spades" }[card.suit];
  return `${card.rank} of ${suitName}`;
}

export function CardFace({
  card,
  selected = false,
  onClick,
  delay = 0,
}: {
  card: Card;
  selected?: boolean;
  onClick?: () => void;
  delay?: number;
}) {
  const red = card.suit === "hearts" || card.suit === "diamonds";
  const joker = card.rank === "JOKER";
  const mark = card.suit ? SUIT[card.suit] : "★";
  const className = `card${red ? " red" : ""}${joker ? " joker" : ""}${selected ? " selected" : ""}`;
  if (onClick) {
    return (
      <button
        type="button"
        className={className}
        style={{ animationDelay: `${delay}ms` }}
        onClick={onClick}
        aria-label={cardLabel(card)}
        aria-pressed={selected}
      >
        <span className="corner">
          <b>{joker ? "J" : card.rank}</b>
          <i>{mark}</i>
        </span>
        <span className="pip">{joker ? "Joker" : mark}</span>
        <span className="corner foot">
          <b>{joker ? "J" : card.rank}</b>
          <i>{mark}</i>
        </span>
      </button>
    );
  }
  return (
    <div className={className} style={{ animationDelay: `${delay}ms` }}>
      <span className="corner">
        <b>{joker ? "J" : card.rank}</b>
        <i>{mark}</i>
      </span>
      <span className="pip">{joker ? "Joker" : mark}</span>
      <span className="corner foot">
        <b>{joker ? "J" : card.rank}</b>
        <i>{mark}</i>
      </span>
    </div>
  );
}

export function CardBack({ count, onClick, label }: { count?: number; onClick?: () => void; label?: string }) {
  const body = (
    <>
      <span className="back-frame" />
      <span className="back-mark">D</span>
      {count != null && <span className="back-count">{count}</span>}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="card back" onClick={onClick} aria-label={label ?? "Card back"}>
        {body}
      </button>
    );
  }
  return (
    <div className="card back" aria-hidden="true">
      {body}
    </div>
  );
}
