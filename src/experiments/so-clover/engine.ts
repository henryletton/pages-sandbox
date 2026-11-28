export const SIDES = ["Top", "Right", "Bottom", "Left"] as const;
export const SLOTS = ["Top left", "Top right", "Bottom left", "Bottom right"] as const;
export const SIDE_SLOTS = [[0, 1], [1, 3], [2, 3], [0, 2]] as const;
export const MAX_EXTRAS = 3;
export type Card = string[]; // Clockwise from top, in its tray orientation.
export interface Placement { card: number; turns: number }
export type Board = Placement[];
export type Draft = (Placement | null)[];
export interface Puzzle { cards: Card[]; answer: Board }
export interface Attempt { board: Board; correct: boolean[]; points: number; finished: boolean }

export function shuffle<T>(values: readonly T[], random = Math.random): T[] {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function dealRound(deck: string[], extra: number, partners: number, random = Math.random): Puzzle[] {
  if (!Number.isInteger(extra) || extra < 0 || extra > MAX_EXTRAS
    || !Number.isInteger(partners) || partners < 1 || partners > 3) throw new Error("Invalid table settings.");
  const count = 4 + extra;
  if (deck.length < 4 * count * (partners + 1)) throw new Error("The word pile is spent. Start a fresh pile to play again.");
  return Array.from({ length: partners + 1 }, () => {
    const cards = Array.from({ length: count }, () => deck.splice(-4));
    const answer = shuffle(cards.map((_, i) => i), random).slice(0, 4)
      .map(card => ({ card, turns: Math.floor(random() * 4) }));
    return { cards, answer };
  });
}

export function edge(cards: Card[], p: Placement, side: number) {
  return cards[p.card][(side - p.turns + 4) % 4];
}

export function pair(cards: Card[], board: Board, side: number) {
  return SIDE_SLOTS[side].map(slot => edge(cards, board[slot], side));
}

export function complete(board: Draft): board is Board {
  return board.length === 4 && board.every(p => p !== null) && new Set(board.map(p => p!.card)).size === 4;
}

function same(a: Placement, b: Placement) {
  return a.card === b.card && a.turns === b.turns;
}

export function verify(puzzle: Puzzle, board: Board, previous?: Attempt): Attempt {
  if (!complete(board) || board.some(p => !Number.isInteger(p.card) || !puzzle.cards[p.card]
    || !Number.isInteger(p.turns) || p.turns < 0 || p.turns > 3)) throw new Error("Place four different cards on the board.");
  if (previous?.finished || previous?.correct.some((locked, i) => locked && !same(board[i], previous.board[i]))) {
    throw new Error("A confirmed card must stay in place.");
  }
  const correct = board.map((p, i) => same(p, puzzle.answer[i]));
  const count = correct.filter(Boolean).length;
  const perfect = !previous && count === 4;
  return { board, correct, points: perfect ? 6 : count, finished: perfect || !!previous };
}

export function validClue(word: string, forbidden: readonly string[]) {
  return /^[a-z]+(?:[-'][a-z]+)*$/i.test(word) && word.length <= 32 && !forbidden.includes(word.toLowerCase());
}

// Rank legal placements using only public cards and the model's ranked associations
// for each side. A retry knows exactly which first-attempt placements were removed.
export function solve(cards: Card[], rankings: string[][], previous?: Attempt): Board {
  const weights = rankings.map(list => new Map(list.map((word, i) => [word, list.length - i])));
  const options = SLOTS.map((_, slot) => cards.flatMap((__, card) => [0, 1, 2, 3].map(turns => {
    const p = { card, turns };
    const score = SIDE_SLOTS.reduce((sum, slots, side) =>
      slots.some(index => index === slot) ? sum + (weights[side].get(edge(cards, p, side)) ?? 0) : sum, 0);
    return { p, score };
  })).filter(({ p }) => !previous || same(p, previous.board[slot]) === previous.correct[slot])
    .sort((a, b) => b.score - a.score));

  let best: Board = [];
  let high = -1;
  const current: Board = [];
  function search(slot: number, used: number, score: number) {
    if (slot === 4) {
      if (score > high) { high = score; best = [...current]; }
      return;
    }
    for (const { p, score: value } of options[slot]) {
      const bit = 1 << p.card;
      if (used & bit) continue;
      current[slot] = p;
      search(slot + 1, used | bit, score + value);
    }
  }
  search(0, 0, 0);
  return best;
}
