import test from "node:test";
import assert from "node:assert/strict";
import { complete, dealRound, edge, pair, shuffle, solve, validClue, verify } from "../src/experiments/so-clover/engine.ts";
import { readClues, scorePartner, writeBoard, writeClue } from "../src/experiments/so-clover/partner.ts";
import { WORDS } from "../src/experiments/so-clover/words.ts";

test("deals every board and decoy from the same non-repeating pile", () => {
  const deck = shuffle(WORDS);
  assert.ok(WORDS.length >= 2000);
  assert.equal(new Set(WORDS).size, WORDS.length);
  for (const extra of [0, 1, 2, 3]) {
    const puzzles = dealRound(deck, extra, 3);
    assert.equal(puzzles.length, 4);
    for (const puzzle of puzzles) {
      assert.equal(puzzle.cards.length, 4 + extra);
      assert.ok(complete(puzzle.answer));
      assert.equal(puzzle.cards.flat().length, 4 * (4 + extra));
    }
  }
  assert.equal(deck.length, WORDS.length - (4 + 5 + 6 + 7) * 16);
  const exhausted = ["one"];
  assert.throws(() => dealRound(exhausted, 0, 1));
  assert.deepEqual(exhausted, ["one"]);
});

const cards = [
  ["violin", "ink", "kite", "pine"], ["cello", "rain", "lamp", "pearl"],
  ["star", "mill", "blanket", "moss"], ["key", "cloud", "basket", "swan"],
  ["hill", "oak", "map", "tea"],
];
const answer = [0, 1, 2, 3].map(card => ({ card, turns: 0 }));
const puzzle = { cards, answer };
const pairs = [["violin", "cello"], ["rain", "cloud"], ["blanket", "basket"], ["pine", "moss"]];

test("reads all four physical edges, including a clockwise turn", () => {
  assert.deepEqual([0, 1, 2, 3].map(i => pair(cards, answer, i)), pairs);
  assert.deepEqual([0, 1, 2, 3].map(i => edge(cards, { card: 0, turns: 1 }, i)), ["pine", "violin", "ink", "kite"]);
});

test("a perfect first earns six; retry locks correct cards and scores up to four", () => {
  assert.equal(verify(puzzle, answer).points, 6);
  const wrong = [...answer.slice(0, 3), { card: 3, turns: 1 }];
  const first = verify(puzzle, wrong);
  assert.deepEqual(first.correct, [true, true, true, false]);
  assert.equal(first.finished, false);
  assert.equal(verify(puzzle, answer, first).points, 4);
  assert.equal(verify(puzzle, wrong, first).points, 3);
  assert.throws(() => verify(puzzle, [answer[1], answer[0], ...answer.slice(2)], first));
  assert.throws(() => verify(puzzle, answer, verify(puzzle, answer, first)));
  assert.throws(() => verify(puzzle, [answer[0], ...answer.slice(0, 3)]));
});

test("model associations reconstruct a rotated board and ignore decoys", () => {
  const rotated = [{ card: 4, turns: 3 }, { card: 0, turns: 1 }, { card: 3, turns: 2 }, { card: 1, turns: 0 }];
  const rankings = [0, 1, 2, 3].map(side => pair(cards, rotated, side));
  assert.deepEqual(solve(cards, rankings), rotated);
  assert.equal(scorePartner({ cards, answer: rotated }, rankings).points, 6);
  const first = verify(puzzle, rotated);
  const retry = solve(cards, rankings, first);
  assert.ok(complete(retry));
  first.correct.forEach((locked, i) => assert.equal(JSON.stringify(retry[i]) === JSON.stringify(first.board[i]), locked));
});

test("clue generation skips printed words and recovers from unusable replies", async () => {
  assert.equal(await writeClue(async () => "Clue: Cello, Strings", pairs[0], cards.flat()), "strings");
  const replies = ["EnjoyableThing", "A"];
  assert.equal(await writeClue(async () => replies.shift(), pairs[0], [...cards.flat(), "nature"]), "journey");
  assert.equal(validClue("ICE", ["ice"]), false);
  assert.equal(validClue("two words", []), false);
  let side = 0;
  const clues = await writeBoard(async prompt => {
    const i = side++;
    assert.ok(pairs[i].every(word => prompt.includes('"'+word+'"')));
    return ["Orchestra", "Weather", "Picnic", "Forest"][i];
  }, puzzle, () => {});
  assert.equal(clues.length, 4);
});

test("solver prompts contain only public vocabulary and the current clue", async () => {
  const prompts = [];
  const clues = ["Orchestra", "Weather", "Picnic", "Forest"];
  const rankings = await readClues(async (prompt, { grammar }) => {
    prompts.push(prompt);
    assert.ok(grammar.includes('"tea"'));
    return pairs[prompts.length - 1].join(", ");
  }, cards, clues, () => {});
  assert.deepEqual(rankings, pairs);
  prompts.forEach((prompt, i) => {
    assert.ok(prompt.includes(cards.flat().join(", ")));
    assert.deepEqual(clues.filter(clue => prompt.includes(clue)), [clues[i]]);
  });
  assert.equal(scorePartner(puzzle, rankings).points, 6);
});
