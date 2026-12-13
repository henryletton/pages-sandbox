import { useState } from "react";
import { CardFace, CloverBoard } from "./Board.tsx";
import { complete, edge, SIDES, SLOTS, verify } from "./engine.ts";
import type { Attempt, Draft, Puzzle } from "./engine.ts";

export default function GuessBoard({ puzzle, clues, name, finish }: {
  puzzle: Puzzle; clues: string[]; name: string; finish: (attempt: Attempt) => void;
}) {
  const [board, setBoard] = useState<Draft>([null, null, null, null]);
  const [selected, setSelected] = useState<number | null>(null);
  const [first, setFirst] = useState<Attempt>();
  const [notice, setNotice] = useState("");
  const [turns, setTurns] = useState(() => puzzle.cards.map(() => 0));
  const selectedSlot = board.findIndex(p => p?.card === selected);
  const tray = puzzle.cards.map((_, i) => i).filter(i => !board.some(p => p?.card === i));

  function chooseSlot(slot: number) {
    if (selected === null || selectedSlot === slot) {
      setSelected(board[slot]?.card ?? null);
      setNotice(board[slot] ? "" : "Choose a card from the tray first.");
      return;
    }
    const next = [...board];
    if (selectedSlot >= 0) next[selectedSlot] = next[slot];
    next[slot] = { card: selected, turns: turns[selected] };
    setBoard(next);
    setSelected(null);
    setNotice(`Placed card ${String.fromCharCode(65 + selected)} at ${SLOTS[slot].toLowerCase()}.`);
  }
  function rotate(delta: number) {
    if (selected === null) return;
    const next = (turns[selected] + delta + 4) % 4;
    setTurns(turns.map((value, i) => i === selected ? next : value));
    setBoard(board.map(p => p?.card === selected ? { ...p, turns: next } : p));
    setNotice(`Card ${String.fromCharCode(65 + selected)} rotated. Top word is ${puzzle.cards[selected][(4 - next) % 4]}.`);
  }
  function submit() {
    if (!complete(board)) return;
    const attempt = verify(puzzle, board, first);
    if (attempt.finished) { finish(attempt); return; }
    setFirst(attempt);
    setSelected(null);
    setBoard(board.map((p, i) => attempt.correct[i] ? p : null));
    setNotice(`${attempt.points} of 4 cards locked. Rebuild the empty slots for your final attempt.`);
  }
  return <div className="sc-play">
    <div className="sc-board-area"><CloverBoard cards={puzzle.cards} board={board} clues={clues} selectedCard={selected} locked={first?.correct} onSlot={chooseSlot} /></div>
    <section className="sc-controls">
      <p className="sc-kicker">{first ? "Final attempt" : "First attempt"}</p>
      <h2>Solve {name}’s clover</h2>
      <p>Choose a card, then a slot. Select a placed card to rotate it or swap it with another slot.</p>
      <div className="sc-tray" role="group" aria-label="Card tray">{tray.map(card =>
        <button key={card} className="sc-tray-card" aria-pressed={selected === card} onClick={() => { setSelected(card); setNotice(""); }}>
          <CardFace cards={puzzle.cards} placement={{ card, turns: turns[card] }} />
        </button>)}</div>
      <div className="sc-adjust"><strong>{selected === null ? "Card controls" : `Selected · Card ${String.fromCharCode(65 + selected)}`}</strong>
        {selected !== null && (
          <dl className="sc-card-words">
            {SIDES.map((side, i) => (
              <div key={side}>
                <dt>{side}</dt>
                <dd>{edge(puzzle.cards, { card: selected, turns: turns[selected] }, i)}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="button-row">
          <button disabled={selected === null} onClick={() => rotate(-1)}>↶ Left</button>
          <button disabled={selected === null} onClick={() => rotate(1)}>↷ Right</button>
          <button disabled={selectedSlot < 0} onClick={() => { setBoard(board.map((p, i) => i === selectedSlot ? null : p)); setSelected(null); }}>Return to tray</button>
        </div>
      </div>
      <p role="status" className="sc-feedback">{notice}</p>
      <button className="button" onClick={submit} disabled={!complete(board)}>Check {first ? "final" : "first"} attempt</button>
    </section>
  </div>;
}
