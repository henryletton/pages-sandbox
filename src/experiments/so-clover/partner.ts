import type { GenerationOptions } from "../local-chat/protocol.ts";
import { pair, SIDES, solve, validClue, verify } from "./engine.ts";
import type { Attempt, Card, Puzzle } from "./engine.ts";
import { WORDS } from "./words.ts";

export type Ask = (prompt: string, options: GenerationOptions) => Promise<string>;
export type Update = (step: string) => void;

const clueVocabulary = new Set([...WORDS, ...`
red yellow blue green purple pink white black golden scarlet crimson indigo amber grey silver bronze copper rainbow
round sharp smooth rough cold hot wet dry quiet loud slow fast frozen warm ancient tiny vast wild tame sweet sour
bitter spicy fresh soft hard deep shallow heavy light steep flat long short bright dark high low left right
picnic royal secret musical electric invisible silent distant double hollow fragrant tropical marine lunar solar magnetic
sticky slippery twisted broken flying floating rolling spinning climbing burning dancing sailing growing falling
repair protect shine hide carry connect collect chase scatter escape bloom guide build shape share spring swallow
`.trim().split(/\s+/)]);

export async function writeClue(ask: Ask, words: string[], forbidden: string[]) {
  const prompt = `Which familiar word connects "${words[0]}" and "${words[1]}"? Think of a place, activity, material or idea associated with both. Give three possible single-word clues, strongest first, separated by commas. Avoid copying either word.`;
  const reply = await ask(prompt, { maxTokens: 48 });
  const candidates = reply.toLowerCase().replace(/\b(?:clues?|suggestions?|options?)\s*:/g, "")
    .split(/[,;\n]/).map(item => item.replace(/^[\s\d*.)"-]+|[\s.!*"]+$/g, ""));
  const word = candidates.find(w => clueVocabulary.has(w) && validClue(w, forbidden));
  if (word) return word;

  // A small model may give prose or invent words. Let it make a bounded
  // multiple-choice association instead of repeatedly asking for free text.
  const options = ["nature", "journey", "craft", "shelter", "power", "change", "balance", "discovery",
    "danger", "memory", "movement", "gathering", "signal", "trade", "pattern", "festival",
    "water", "growth", "home", "time", "work", "play", "light", "strength"].filter(w => !forbidden.includes(w));
  const letters = options.map((_, i) => String.fromCharCode(65 + i));
  const menu = options.map((w, i) => `${letters[i]}) ${w}`).join(", ");
  const choice = await ask(`Choose the idea that best connects "${words[0]}" and "${words[1]}". ${menu}. Answer with the option letter only.`, {
    grammar: "root ::= " + letters.map(letter => JSON.stringify(letter)).join(" | "), maxTokens: 4,
  });
  const index = letters.indexOf(choice.trim().toUpperCase().replace(/[.)]$/, ""));
  if (index >= 0) return options[index];
  throw new Error("The model could not choose a clue. Try this turn again.");
}

// Only shuffled tray words and published clues cross this boundary.
export async function readClues(ask: Ask, cards: Card[], clues: string[], update: Update) {
  const words = cards.flat();
  const grammar = 'root ::= word ", " word ", " word ", " word ", " word ", " word\nword ::= ' +
    words.map(word => JSON.stringify(word)).join(" | ");
  const rankings: string[][] = [];
  for (const [i, clue] of clues.entries()) {
    update(`Reading your ${SIDES[i].toLowerCase()} clue (${i + 1}/4)…`);
    const reply = await ask(`Clue: "${clue}". Which six different words in this list have the strongest association with the clue? Rank them strongest first, separated by commas. Word list: ${words.join(", ")}.`, { grammar, maxTokens: 64 });
    const ranked = [...new Set(reply.toLowerCase().split(",").map(word => word.trim()).filter(word => words.includes(word)))];
    if (!ranked.length) throw new Error("The model returned an unreadable guess. Try this turn again.");
    rankings.push(ranked);
  }
  return rankings;
}

export function scorePartner(puzzle: Puzzle, rankings: string[][]): Attempt {
  const first = verify(puzzle, solve(puzzle.cards, rankings));
  return first.finished ? first : verify(puzzle, solve(puzzle.cards, rankings, first), first);
}

export async function writeBoard(ask: Ask, puzzle: Puzzle, update: Update) {
  const clues: string[] = [];
  const forbidden = puzzle.cards.flat();
  for (let i = 0; i < 4; i++) {
    update(`Writing the ${SIDES[i].toLowerCase()} clue for your puzzle (${i + 1}/4)…`);
    clues.push(await writeClue(ask, pair(puzzle.cards, puzzle.answer, i), [...forbidden, ...clues.map(clue => clue.toLowerCase())]));
  }
  return clues;
}
