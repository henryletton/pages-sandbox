import { edge, SIDES, SLOTS } from "./engine.ts";
import type { Card, Draft, Placement } from "./engine.ts";

export function CardFace({ cards, placement }: { cards: Card[]; placement: Placement }) {
  return <span className="sc-card">
    <b className="sc-card-id">{String.fromCharCode(65 + placement.card)}</b>
    {SIDES.map((side, i) => <span key={side} className={`sc-word sc-word-${i}`}>
      <span className="sc-sr">{side} </span>{edge(cards, placement, i)}
    </span>)}
  </span>;
}

interface Props {
  cards: Card[];
  board: Draft;
  clues: string[];
  locked?: boolean[];
  selectedCard?: number | null;
  onSlot?: (slot: number) => void;
}

export function CloverBoard({ cards, board, clues, locked, selectedCard, onSlot }: Props) {
  return <div className="sc-board" role="group" aria-label="Clover board">
    {SIDES.map((side, i) => <span className={`sc-side sc-side-${i}`} key={side}>
      <span className="sc-sr">{side} clue </span>{clues[i] || side}
    </span>)}
    <div className="sc-grid">{SLOTS.map((name, i) => {
      const p = board[i];
      const face = p ? <CardFace cards={cards} placement={p} /> : <span className="sc-empty">{name}</span>;
      return onSlot ? <button key={name} className="sc-slot" aria-pressed={p !== null && selectedCard === p.card} disabled={locked?.[i]} onClick={() => onSlot(i)}>
        <span className="sc-sr">{name} slot. </span>{face}{locked?.[i] && <span className="sc-lock">✓ Locked</span>}
      </button> : <div key={name} className="sc-slot"><span className="sc-sr">{name} slot. </span>{face}</div>;
    })}</div>
  </div>;
}

export const exampleCards = [
  ["violin", "ink", "kite", "pine"], ["cello", "rain", "lamp", "pearl"],
  ["star", "mill", "blanket", "moss"], ["key", "cloud", "basket", "swan"],
];
export const exampleBoard = exampleCards.map((_, card) => ({ card, turns: 0 }));
