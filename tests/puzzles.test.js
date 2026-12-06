import test from 'node:test';
import assert from 'node:assert/strict';

import { CELLS, formatGrid, isSolved, parsePuzzle } from '../js/engine.js';
import { PUZZLES, DIFFICULTIES } from '../js/puzzles.js';
import { countSolutions, ratePuzzle } from '../dev/solver.mjs';
import { TIERS as TIER_SPECS } from '../dev/tiers.mjs';
import { dailySpec } from '../js/daily.js';

const TIERS = TIER_SPECS.map((t) => t.difficulty);
// clue bands and technique gates the generator guarantees per tier
const BANDS = Object.fromEntries(TIER_SPECS.map((t) => [t.difficulty, t.clues]));
const GATES = Object.fromEntries(TIER_SPECS.map((t) => [t.difficulty, t.ratings]));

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
        else assert.notEqual(answer[i], 0, `${tier}: solution leaves an empty cell empty`);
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

test('every puzzle rates to the technique gate its tier declares', () => {
  for (const tier of TIERS) {
    const gate = GATES[tier];
    for (const [puzzle] of PUZZLES[tier]) {
      const rating = ratePuzzle(parsePuzzle(puzzle));
      assert.ok(
        gate.includes(rating),
        `${tier}: puzzle rates as ${JSON.stringify(rating)}, gate is [${gate.map(JSON.stringify)}]`,
      );
    }
  }
});

test('every puzzle in the bank is reachable as a daily', () => {
  const bank = new Set();
  for (const tier of TIERS) PUZZLES[tier].forEach((_, i) => bank.add(`${tier}:${i}`));
  assert.equal(bank.size, 48, 'the shipped bank is 48 puzzles');

  // One year of dates is the pool the rotation has to cover. A hash whose tier
  // and slot bits correlate (raw FNV-1a over near-identical date strings) hits
  // only a narrow diagonal of the (tier, slot) grid and strands most of it.
  const seen = new Set();
  for (let day = 0; day < 366; day++) {
    const spec = dailySpec(new Date(2025, 0, 1 + day));
    const index = PUZZLES[spec.difficulty].findIndex(([puzzle]) => puzzle === spec.puzzle);
    assert.ok(index >= 0, `${spec.key}: daily is not an entry of its own tier`);
    assert.equal(spec.solution, PUZZLES[spec.difficulty][index][1], `${spec.key}: solution mismatch`);
    seen.add(`${spec.difficulty}:${index}`);
  }

  assert.deepEqual(
    [...bank].filter((id) => !seen.has(id)),
    [],
    'a year of dailies never reaches these bank entries',
  );
  for (const tier of TIERS) {
    const hits = [...seen].filter((id) => id.startsWith(`${tier}:`)).length;
    assert.ok(hits >= 8, `${tier} is starved by the rotation: only ${hits} of its puzzles were picked`);
  }
});

test('a full grid with a conflict is not counted as a solution', () => {
  const answer = parsePuzzle(PUZZLES.easy[0][1]);
  assert.equal(countSolutions(answer, 2), 1, 'a legal full grid is its own one solution');
  // break legality without emptying anything: candidates are only checked for
  // the empty cells, so the search would call this finished
  const broken = Uint8Array.from(answer);
  broken[0] = broken[1];
  assert.equal(countSolutions(broken, 2), 0, 'a contradictory full grid is no solution');
});

test('no puzzle in the bank is already solved or empty', () => {
  for (const tier of TIERS) {
    for (const [puzzle] of PUZZLES[tier]) {
      const filled = puzzle.replace(/\./g, '').length;
      assert.ok(filled > 0 && filled < CELLS, `${tier}: degenerate puzzle`);
    }
  }
});
