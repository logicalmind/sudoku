import test from 'node:test';
import assert from 'node:assert/strict';

import { CELLS, formatGrid, isSolved, parsePuzzle } from '../js/engine.js';
import { PUZZLES, DIFFICULTIES } from '../js/puzzles.js';
import { countSolutions } from '../dev/solver.mjs';

const TIERS = ['easy', 'medium', 'hard', 'expert'];
// clue bands the generator guarantees per tier
const BANDS = { easy: [32, 36], medium: [28, 31], hard: [24, 27], expert: [22, 24] };

test('the bank covers every difficulty with distinct puzzles', () => {
  assert.deepEqual(DIFFICULTIES, TIERS);
  const all = new Set();
  for (const tier of TIERS) {
    const list = PUZZLES[tier];
    assert.ok(list.length >= 8, `${tier} needs a usable supply, got ${list.length}`);
    for (const [puzzle] of list) {
      assert.equal(puzzle.length, CELLS, `${tier} entry must be 81 chars`);
      assert.ok(!all.has(puzzle), `${tier} puzzle repeats across the bank`);
      all.add(puzzle);
    }
  }
});

test('every shipped puzzle is uniquely solvable, and its solution is the solution', () => {
  for (const tier of TIERS) {
    for (const [puzzle, solution] of PUZZLES[tier]) {
      const grid = parsePuzzle(puzzle);
      const answer = parsePuzzle(solution);
      assert.equal(countSolutions(grid, 2), 1, `${tier}: ${puzzle} is not uniquely solvable`);
      assert.equal(isSolved(answer), true, `${tier}: ${solution} is not a legal full grid`);
      for (let i = 0; i < CELLS; i++) {
        if (grid[i] !== 0) assert.equal(answer[i], grid[i], `${tier}: solution contradicts a clue`);
        else assert.notEqual(grid[i], answer[i], `${tier}: puzzle has a stray digit`);
      }
      assert.equal(formatGrid(grid), puzzle, `${tier}: puzzle text is not canonical`);
    }
  }
});

test('difficulty tiers really get harder', () => {
  const clues = (tier) => PUZZLES[tier].reduce((n, [p]) => n + p.replace(/\./g, '').length, 0) / PUZZLES[tier].length;
  for (let i = 1; i < TIERS.length; i++) {
    assert.ok(
      clues(TIERS[i]) < clues(TIERS[i - 1]),
      `${TIERS[i]} should have fewer clues than ${TIERS[i - 1]}`,
    );
  }
  for (const tier of TIERS) {
    const [lo, hi] = BANDS[tier];
    for (const [puzzle] of PUZZLES[tier]) {
      const n = puzzle.replace(/\./g, '').length;
      assert.ok(n >= lo && n <= hi, `${tier} puzzle has ${n} clues, expected ${lo}-${hi}`);
    }
  }
});

test('no puzzle in the bank is already solved or empty', () => {
  for (const tier of TIERS) {
    for (const [puzzle] of PUZZLES[tier]) {
      const filled = puzzle.replace(/\./g, '').length;
      assert.ok(filled > 0 && filled < CELLS, `${tier}: degenerate puzzle`);
    }
  }
});
