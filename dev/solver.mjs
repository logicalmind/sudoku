// Dev-only Sudoku solver + difficulty rater. NOT shipped to the browser:
// the page ships puzzle/solution pairs, so no solving happens at runtime.
// Used by dev/generate-puzzles.mjs to build js/puzzles.js and by
// tests/puzzles.test.js to prove the shipped puzzles are legal and uniquely
// solvable.

import {
  BOX,
  CELLS,
  EMPTY,
  PEERS,
  SIZE,
  UNITS,
  bitCount,
  candidatesFor,
  conflictCount,
  digitsOf,
} from '../js/engine.js';

/** Digit whose bit is set in a single-bit mask. */
const DIGIT_OF = new Int8Array(1 << 10);
for (let d = 1; d <= 9; d++) DIGIT_OF[1 << d] = d;

/** Deterministic PRNG so a generated puzzle file is reproducible from its seeds. */
export function rng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function clueCount(grid) {
  let n = 0;
  for (let i = 0; i < CELLS; i++) if (grid[i] !== EMPTY) n++;
  return n;
}

/** Empty cell with the fewest candidates (-1 when the grid is complete). */
function pickEmpty(grid) {
  let best = -1;
  let bestCount = 10;
  for (let i = 0; i < CELLS; i++) {
    if (grid[i] !== EMPTY) continue;
    const n = bitCount(candidatesFor(grid, i));
    if (n < bestCount) {
      best = i;
      bestCount = n;
      if (n <= 1) break;
    }
  }
  return best;
}

/**
 * Fills `grid` in place with a legal complete grid (backtracking + MRV).
 * Returns false when `grid` admits no completion. `rand` orders candidates so
 * different seeds yield different solutions.
 */
export function fillGrid(grid, rand = Math.random) {
  const cell = pickEmpty(grid);
  if (cell === -1) return true;
  for (const d of shuffle(digitsOf(candidatesFor(grid, cell)), rand)) {
    grid[cell] = d;
    if (fillGrid(grid, rand)) return true;
    grid[cell] = EMPTY;
  }
  return false;
}

/**
 * Solution count, stopping at `limit` — a count of 1 means the puzzle is well
 * posed. The full grid is re-checked rather than trusted: candidates only ever
 * exclude conflicts with what is already placed, so a grid handed in already
 * contradictory (two 7s in a row) would otherwise reach "complete" and be
 * counted as a solution. The search prunes nothing, so the check is once per
 * leaf and the loop still stops at `limit`.
 */
export function countSolutions(input, limit = 2) {
  const grid = Uint8Array.from(input);
  let found = 0;
  (function search() {
    if (found >= limit) return;
    const cell = pickEmpty(grid);
    if (cell === -1) {
      if (conflictCount(grid) === 0) found++;
      return;
    }
    for (const d of digitsOf(candidatesFor(grid, cell))) {
      grid[cell] = d;
      search();
      grid[cell] = EMPTY;
      if (found >= limit) return;
    }
  })();
  return found;
}

// ---------------------------------------------------------------------------
// Difficulty rating: how hard is this puzzle for a human?
// ---------------------------------------------------------------------------

export const TECHNIQUES = ['empty', 'naked-single', 'hidden-single', 'naked-pair', 'advanced'];

/**
 * Solves with a small human technique arsenal over an explicit candidate grid:
 * naked single, hidden single, naked pair/triple, pointing claim, box/line claim.
 * Returns the name of the hardest technique that was *necessary* to finish, or
 * null when the puzzle resists every one of them (needs chaining or guessing).
 */
export function ratePuzzle(input) {
  const grid = Uint8Array.from(input);
  if (!grid.includes(EMPTY)) return 'empty';

  const cands = new Uint16Array(CELLS);
  for (let i = 0; i < CELLS; i++) cands[i] = candidatesFor(grid, i);

  let dead = false; // a candidate set went empty: the branch is unsolvable

  const place = (cell, d) => {
    grid[cell] = d;
    cands[cell] = 0;
    for (const peer of PEERS[cell]) cands[peer] &= ~(1 << d);
  };
  const erase = (cell, mask) => {
    if (grid[cell] !== EMPTY) return false;
    const next = cands[cell] & ~mask;
    if (next === cands[cell]) return false;
    cands[cell] = next;
    if (next === 0) {
      dead = true;
      return false;
    }
    if (bitCount(next) === 1) place(cell, DIGIT_OF[next]);
    return true;
  };

  let hardest = 0;
  while (!dead) {
    let progress = false;

    // naked single
    for (let i = 0; i < CELLS && !dead; i++) {
      if (grid[i] === EMPTY && bitCount(cands[i]) === 1) {
        place(i, DIGIT_OF[cands[i]]);
        hardest = Math.max(hardest, 1);
        progress = true;
      }
    }
    if (dead) return null;
    if (!grid.includes(EMPTY)) return TECHNIQUES[hardest];
    if (progress) continue;

    // hidden single: some digit has exactly one home in a unit
    unitLoop: for (const unit of UNITS) {
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << d;
        let target = -1;
        let n = 0;
        let already = false;
        for (const cell of unit) {
          if (grid[cell] === d) {
            already = true;
            break;
          }
          if (grid[cell] === EMPTY && cands[cell] & bit) {
            target = cell;
            n++;
          }
        }
        if (already) continue;
        if (n === 0) return null; // digit has nowhere to go: unsolvable state
        if (n === 1) {
          place(target, d);
          hardest = Math.max(hardest, 2);
          progress = true;
          break unitLoop;
        }
      }
    }
    if (progress) continue;

    // naked pair / triple: k cells whose candidates are the same k digits
    for (const unit of UNITS) {
      const groups = new Map();
      for (const cell of unit) {
        if (grid[cell] !== EMPTY) continue;
        const size = bitCount(cands[cell]);
        if (size < 2 || size > 3) continue;
        if (!groups.has(cands[cell])) groups.set(cands[cell], []);
        groups.get(cands[cell]).push(cell);
      }
      for (const [mask, cells] of groups) {
        if (cells.length < bitCount(mask)) continue;
        const locked = new Set(cells);
        for (const cell of unit) {
          if (locked.has(cell)) continue;
          if (erase(cell, mask)) {
            hardest = Math.max(hardest, 3);
            progress = true;
          }
        }
      }
      if (progress) break;
    }
    if (dead) return null;
    if (progress) continue;

    // pointing: a digit within a box is confined to one line, so drop it
    // from the rest of that line
    for (let box = 0; box < 9; box++) {
      const unit = UNITS[18 + box];
      const inBox = new Set(unit);
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << d;
        const homes = unit.filter((c) => grid[c] === EMPTY && cands[c] & bit);
        if (homes.length < 2) continue;
        const rows = new Set(homes.map((c) => (c / SIZE) | 0));
        const cols = new Set(homes.map((c) => c % SIZE));
        if (rows.size === 1) {
          const r = (homes[0] / SIZE) | 0;
          for (let c = 0; c < SIZE; c++) {
            const cell = r * SIZE + c;
            if (!inBox.has(cell) && erase(cell, bit)) {
              hardest = Math.max(hardest, 4);
              progress = true;
            }
          }
        } else if (cols.size === 1) {
          const c = homes[0] % SIZE;
          for (let r = 0; r < SIZE; r++) {
            const cell = r * SIZE + c;
            if (!inBox.has(cell) && erase(cell, bit)) {
              hardest = Math.max(hardest, 4);
              progress = true;
            }
          }
        }
      }
      if (progress) break;
    }
    if (dead) return null;
    if (progress) continue;

    // box/line: a digit on one line lives in a single box, so drop it from
    // that box's cells outside the line
    for (let line = 0; line < 18; line++) {
      const unit = UNITS[line];
      const inLine = new Set(unit);
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << d;
        const homes = unit.filter((c) => grid[c] === EMPTY && cands[c] & bit);
        if (homes.length < 2) continue;
        const boxes = new Set(
          homes.map((c) => (((c / SIZE) | 0) / BOX | 0) * BOX + (((c % SIZE) / BOX) | 0)),
        );
        if (boxes.size !== 1) continue;
        for (const cell of UNITS[18 + [...boxes][0]]) {
          if (inLine.has(cell)) continue;
          if (cands[cell] & bit && erase(cell, bit)) {
            hardest = Math.max(hardest, 4);
            progress = true;
          }
        }
      }
      if (progress) break;
    }
    if (dead) return null;
    if (progress) continue;

    return null; // beyond the arsenal
  }
  return null;
}

// ---------------------------------------------------------------------------
// Puzzle construction
// ---------------------------------------------------------------------------

const mirrorOf = (cell) => CELLS - 1 - cell;

/**
 * Digs holes out of a complete grid while uniqueness survives, stopping at
 * `targetClues`. Symmetric mode removes 180°-rotationally opposite pairs, the
 * clue layout players recognise. Keeps sweeping in fresh random orders until the
 * target is hit or a whole pass removes nothing. Returns the untouched solution;
 * `grid` becomes the puzzle.
 */
export function dig(grid, rand = Math.random, { symmetric = true, targetClues = 30 } = {}) {
  const solution = Uint8Array.from(grid);
  const cells = [...Array(CELLS).keys()];
  let stalled = false;
  while (!stalled && clueCount(grid) > targetClues) {
    let removed = 0;
    for (const cell of shuffle(cells, rand)) {
      if (clueCount(grid) <= targetClues) break;
      const partners = symmetric ? [cell, mirrorOf(cell)] : [cell];
      if (partners.some((c) => grid[c] === EMPTY)) continue;
      const backup = partners.map((c) => grid[c]);
      for (const c of partners) grid[c] = EMPTY;
      if (countSolutions(grid, 2) === 1) {
        removed++;
        continue;
      }
      partners.forEach((c, i) => {
        grid[c] = backup[i];
      });
    }
    if (removed === 0) stalled = true;
  }
  return solution;
}

/**
 * One deterministic attempt: complete grid -> symmetric dig to `targetClues` ->
 * rate. `rating` is null when the puzzle resists every rated technique, which is
 * what the expert tier wants.
 */
export function generate(seed, { targetClues = 30, symmetric = true } = {}) {
  const rand = rng(seed);
  const solution = new Uint8Array(CELLS);
  if (!fillGrid(solution, rand)) return null;
  const puzzle = Uint8Array.from(solution);
  dig(puzzle, rand, { symmetric, targetClues });
  return {
    seed,
    puzzle,
    solution,
    clues: clueCount(puzzle),
    rating: ratePuzzle(puzzle),
  };
}
