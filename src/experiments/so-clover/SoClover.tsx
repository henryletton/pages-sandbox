import { useEffect, useRef, useState } from "react";
import { availableModels, inspectDevice } from "../local-chat/compatibility.ts";
import { getCacheStatus } from "../local-chat/model-cache.ts";
import type { LocalModel } from "../local-chat/models.ts";
import { CloverBoard, exampleBoard, exampleCards } from "./Board.tsx";
import { dealRound, MAX_EXTRAS, pair, shuffle, SIDES, validClue } from "./engine.ts";
import type { Attempt, Puzzle } from "./engine.ts";
import GuessBoard from "./GuessBoard.tsx";
import { readClues, scorePartner, writeBoard, writeClue } from "./partner.ts";
import { usePartner } from "./usePartner.ts";
import { WORDS } from "./words.ts";
import "./so-clover.css";

interface Table { models: LocalModel[]; puzzles: Puzzle[] }
interface Result { ai: Attempt; human: Attempt; clues: string[] }
const exampleClues = ["Orchestra", "Weather", "Picnic", "Forest"];

function Rules() {
  return <details className="sc-rules"><summary>How to play &amp; score</summary>
    <p>Four cards form a square. Each outside edge shows two words. Write a single connecting word for each pair. For example, <b>violin</b> and <b>cello</b> could share <b>Orchestra</b>. Avoid the words printed on the cards and their variants.</p>
    <p>The solver gets the four clues and a shuffled tray. Place and rotate four cards to recreate the original square. A perfect first attempt earns 6 points. Otherwise, correct cards lock in place and the final attempt earns 1 point per correct card. You and each partner can earn 12 points together.</p>
    <p>Based on François Romain’s <a href="https://www.rprod.com/en/games/so-clover">So Clover!</a></p>
  </details>;
}

function Setup({ start, remaining, refreshPile }: {
  start: (models: LocalModel[], extra: number) => void; remaining: number; refreshPile: () => void;
}) {
  const [options, setOptions] = useState<LocalModel[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [extra, setExtra] = useState(1);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    async function inspect() {
      try {
        const eligible = availableModels(await inspectDevice());
        const cached = await Promise.all(eligible.map(async model => await getCacheStatus(model) === "downloaded"));
        const ready = eligible.filter((_, i) => cached[i]);
        if (current) { setOptions(ready); setIds(ready.slice(0, 1).map(model => model.id)); }
      } catch (cause) {
        if (current) setError(cause instanceof Error ? cause.message : "Could not inspect this browser’s model storage.");
      } finally { if (current) setChecking(false); }
    }
    void inspect();
    return () => { current = false; };
  }, []);
  const enough = remaining >= (ids.length + 1) * (extra + 4) * 4;
  return <div className="sc-play sc-setup">
    <figure className="sc-preview"><CloverBoard cards={exampleCards} board={exampleBoard} clues={exampleClues} />
      <figcaption>Example clover · Read the two words along each outside edge.</figcaption>
    </figure>
    <section className="sc-controls">
      <h2>Set the table</h2>
      <fieldset><legend>Model partners</legend>
        <p className="sc-help">Choose up to three downloaded models. Each plays both roles.</p>
        {checking && <p role="status">Checking this device…</p>}
        {error && <p className="notice error" role="alert">{error}</p>}
        {!checking && !error && !options.length && <p className="sc-feedback">Download a compatible model in Local Chat, then return here to play.</p>}
        {options.map(model => <label className="sc-model" key={model.id}>
          <input type="checkbox" checked={ids.includes(model.id)} disabled={ids.length >= 3 && !ids.includes(model.id)}
            onChange={e => setIds(e.target.checked ? [...ids, model.id] : ids.filter(id => id !== model.id))} />
          {model.name}
        </label>)}
        {!checking && <a className="sc-link" href="#/local-chat">{options.length ? "Manage downloads" : "Open model downloads"} ↗</a>}
      </fieldset>
      <label className="field sc-extras"><strong>Extra cards per puzzle</strong>
        <select value={extra} onChange={e => setExtra(Number(e.target.value))}>
          {Array.from({ length: MAX_EXTRAS + 1 }, (_, n) => <option key={n} value={n}>{n}{n === 1 ? " · Classic" : n === 0 ? " · No decoys" : ""}</option>)}
        </select>
      </label>
      {!enough && <button className="sc-link" onClick={refreshPile}>Shuffle a fresh word pile</button>}
      <button className="button" disabled={!ids.length || !enough} onClick={() => start(ids.map(id => options.find(model => model.id === id)!), extra)}>Deal the cards →</button>
    </section>
  </div>;
}

function Game({ table, end }: { table: Table; end: () => void }) {
  const [clues, setClues] = useState(["", "", "", ""]);
  const [hints, setHints] = useState(["", "", "", ""]);
  const [results, setResults] = useState<Result[]>([]);
  const [prepared, setPrepared] = useState<{ ai: Attempt; clues: string[] } | null>(null);
  const [phase, setPhase] = useState<"write" | "pass" | "solve" | "review">("write");
  const [explanations, setExplanations] = useState<Record<string, string>>({});
  const partner = usePartner();
  const busy = !!partner.status;
  const own = table.puzzles[0];
  const index = results.length;
  const model = table.models[index];
  const puzzle = table.puzzles[index + 1];
  const banned = own.cards.flat();
  const allClues = clues.map(clue => clue.trim());
  const total = results.reduce((sum, r) => sum + r.ai.points + r.human.points, 0);
  const complete = index === table.models.length;
  const sides = SIDES.map((_, side) => pair(own.cards, own.answer, side));

  function suggest(side: number) {
    void partner.run(table.models[0], async (ask, update) => {
      update(`Suggesting a clue for ${sides[side].join(" + ")}…`);
      const clue = await writeClue(ask, sides[side], [...banned, ...hints.map(h => h.toLowerCase())]);
      setHints(current => current.map((old, i) => i === side ? clue : old));
    });
  }
  function prepare() {
    void partner.run(model, async (ask, update) => {
      const rankings = await readClues(ask, own.cards, allClues, update);
      const ai = scorePartner(own, rankings);
      const written = await writeBoard(ask, puzzle, update);
      setPrepared({ ai, clues: written });
      setPhase("solve");
    });
  }
  function finish(human: Attempt) {
    if (!prepared) return;
    setResults([...results, { ...prepared, human }]);
    setPrepared(null);
    setPhase("review");
    partner.release();
  }
  function explain(player: number, side: number) {
    const actual = pair(own.cards, results[player].ai.board, side);
    void partner.run(table.models[player], async (ask, update) => {
      update("Considering that association…");
      const explanation = await ask(`In one short sentence, describe a possible connection between the clue "${allClues[side]}" and the two words "${actual[0]}" and "${actual[1]}". If the connection is weak, say so.`, { maxTokens: 72 });
      setExplanations(current => ({ ...current, [`${player}-${side}`]: explanation }));
    });
  }
  return <>
    {phase === "write" && <div className="sc-play">
      <div className="sc-board-area"><CloverBoard cards={own.cards} board={own.answer} clues={clues} /></div>
      <section className="sc-controls"><h2>Write your four clues</h2>
        <p>Give each pair a one-word clue. Every partner will solve this same board.</p>
        {SIDES.map((side, i) => <div key={side} className="sc-clue-row">
          <label htmlFor={`sc-clue-${i}`}><small>{side}</small> {sides[i].join(" + ")}</label>
          <div><input id={`sc-clue-${i}`} maxLength={32} autoComplete="off" value={clues[i]}
            onChange={e => setClues(clues.map((old, j) => i === j ? e.target.value : old))} />
            <button disabled={busy} onClick={() => suggest(i)} aria-label={`Suggest a clue for ${sides[i].join(" and ")}`}>Suggest a clue</button></div>
          {clues[i].trim() && !validClue(allClues[i], banned) && <small>Use one word that doesn’t appear on a card.</small>}
          {hints[i] && <button className="sc-link" onClick={() => setClues(clues.map((old, j) => i === j ? hints[i] : old))}>Use “{hints[i]}”</button>}
        </div>)}
        <button className="button" disabled={busy || !allClues.every(word => validClue(word, banned))}
          onClick={() => { setPhase("pass"); }}>Lock in clues →</button>
      </section>
    </div>}
    {phase === "pass" && <section className="sc-controls sc-pass">
      <p className="sc-kicker">Partner {index + 1} of {table.models.length}</p>
      <h2>{model.name}’s turn</h2>
      <p>Your partner will solve your clues, then write four for you.</p>
      <p className="sc-locked-clues">{allClues.join(" · ")}</p>
      <button className="button" disabled={busy} onClick={prepare}>Play partner turn →</button>
    </section>}
    {phase === "solve" && prepared && <GuessBoard key={index} name={model.name} puzzle={puzzle} clues={prepared.clues} finish={finish} />}
    {phase === "review" && <section className="sc-results">
      <header className="sc-score"><div><p className="sc-kicker">{complete ? "Final score" : "Table score so far"}</p>
        <h2>{total}<span> / {12 * results.length}</span></h2></div>
        <button className="button" disabled={busy} onClick={complete ? end : () => setPhase("pass")}>{complete ? "Play again" : "Next partner →"}</button>
      </header>
      {results.map((r, player) => <article key={table.models[player].id} className="sc-result">
        <h3>You + {table.models[player].name} <span>{r.ai.points + r.human.points}/12</span></h3>
        <p>You solved their board for <b>{r.human.points}/6</b>. They solved yours for <b>{r.ai.points}/6</b>.</p>
        <details><summary>Reveal their original board</summary>
          <CloverBoard cards={table.puzzles[player + 1].cards} board={table.puzzles[player + 1].answer} clues={r.clues} />
        </details>
        <details><summary>What else could my clues mean?</summary>
          {allClues.map((clue, side) => <div className="sc-reading" key={side}>
            <strong>{clue}</strong>
            <span>Your pair · {sides[side].join(" + ")}</span>
            <span>Their guess · {pair(own.cards, r.ai.board, side).join(" + ")}</span>
            {explanations[`${player}-${side}`] ? <p>{explanations[`${player}-${side}`]}</p>
              : <button className="sc-link" disabled={busy} onClick={() => explain(player, side)}>Explain this association</button>}
          </div>)}
        </details>
      </article>)}
    </section>}
    {busy && <div className="sc-status"><span role="status">{partner.status}</span> <button onClick={partner.cancel}>Cancel</button></div>}
    {partner.error && <p className="notice error" role="alert">{partner.error}</p>}
    {!complete && <details className="sc-leave"><summary>Leave this table</summary><p>This ends the current game.</p>
      <button onClick={end}>End game</button></details>}
  </>;
}

export default function SoClover() {
  const deck = useRef<string[] | null>(null);
  const [remaining, setRemaining] = useState(WORDS.length);
  const [table, setTable] = useState<Table | null>(null);
  function start(models: LocalModel[], extra: number) {
    deck.current ??= shuffle(WORDS);
    const puzzles = dealRound(deck.current, extra, models.length);
    setRemaining(deck.current.length);
    setTable({ models, puzzles });
  }
  return <div className="sc wrap">
    <header className="sc-intro"><div><h1>So <em>Clover!</em></h1>
      <p>Four clues. Four cards. Find the words your partner had in mind.</p></div>
      <span className="sc-flower" aria-hidden="true">✤</span>
    </header>
    {table ? <Game table={table} end={() => setTable(null)} />
      : <Setup remaining={remaining} refreshPile={() => { deck.current = shuffle(WORDS); setRemaining(WORDS.length); }} start={start} />}
    <Rules />
  </div>;
}
