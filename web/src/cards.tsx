import type { Card } from "@engine/cards.ts";
import cardBack from "./assets/card-back.png";
import jokerArt from "./assets/joker.png";

const FACES = import.meta.glob("./assets/faces/*.png", { eager: true, import: "default" }) as Record<string, string>;

export function cardLabel(card: Card): string {
  if (card.rank === "JOKER" || card.suit == null) return "Joker";
  const suitName = { hearts: "hearts", diamonds: "diamonds", clubs: "clubs", spades: "spades" }[card.suit];
  return `${card.rank} of ${suitName}`;
}

function faceArt(card: Card): string | undefined {
  if (!card.suit || card.rank === "JOKER") return undefined;
  return FACES[`./assets/faces/${card.suit}-${card.rank}.png`];
}

function Face({ card }: { card: Card }) {
  if (card.rank === "JOKER") {
    return <img className="card-art" src={jokerArt} alt="" draggable={false} />;
  }
  const art = faceArt(card);
  if (!art) return null;
  return <img className="card-art" src={art} alt="" draggable={false} />;
}

export function CardFace({
  card,
  selected = false,
  onClick,
  delay = 0,
  className: extraClass,
}: {
  card: Card;
  selected?: boolean;
  onClick?: () => void;
  delay?: number;
  className?: string;
}) {
  const red = card.suit === "hearts" || card.suit === "diamonds";
  const joker = card.rank === "JOKER";
  const className = `card faced${red ? " red" : ""}${joker ? " joker" : ""}${selected ? " selected" : ""}${extraClass ? ` ${extraClass}` : ""}`;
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
        <Face card={card} />
      </button>
    );
  }
  return (
    <div className={className} style={{ animationDelay: `${delay}ms` }}>
      <Face card={card} />
    </div>
  );
}

export function playerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0].slice(0, 1)}${parts[parts.length - 1].slice(0, 1)}`.toUpperCase();
}

export function CardBack({
  count,
  name,
  onClick,
  label,
  className: extraClass,
}: {
  count?: number;
  name?: string;
  onClick?: () => void;
  label?: string;
  className?: string;
}) {
  const className = `card back${extraClass ? ` ${extraClass}` : ""}`;
  const body = (
    <>
      <img className="card-art" src={cardBack} alt="" draggable={false} />
      {name ? <span className="back-mark">{playerInitials(name)}</span> : null}
      {count != null && <span className="back-count">{count}</span>}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick} aria-label={label ?? "Card back"}>
        {body}
      </button>
    );
  }
  return (
    <div className={className} aria-hidden="true">
      {body}
    </div>
  );
}
