import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALL_DIGITS,
  CELLS,
  EMPTY,
  PEERS,
  UNITS,
  bitCount,
  boxOf,
  candidatesFor,
  cellIndex,
  colOf,
  conflictCount,
  digitsOf,
  findConflicts,
  formatGrid,
  formatTime,
  givenMask,
  isFull,
  isSolved,
  parsePuzzle,
  pruneNotes,
  rowOf,
  violatesPeers,
} from '../js/engine.js';

// The 17-clue classic puzzle and its unique solution.
const CLASSIC = [
  '53..7....',
  '6..195...',
  '.98....6.',
  '8...6...3',
  '4..8.3..1',
  '7...2...6',
  '.6....28.',
  '...419..5',
  '....8..79',
].join('');

const CLASSIC_SOLUTION = [
  '534678912',
  '672195348',
  '198342567',
  '859761423',
  '426853791',
  '713924856',
  '961537284',
  '287419635',
  '345286179',
].join('');

test('units cover every row, column and box exactly once', () => {
  assert.equal(UNITS.length, 27);
  for (const unit of UNITS) {
    assert.equal(unit.length, 9);
    assert.equal(new Set(unit).size, 9);
  }
  const coverage = new Map();
  for (const unit of UNITS) for (const cell of unit) coverage.set(cell, (coverage.get(cell) ?? 0) + 1);
  assert.equal(coverage.size, CELLS);
  for (const cell of UNITS[0]) assert.equal(coverage.get(cell), 3, 'each cell sits in a row, column and box');
});

test('peers are symmetric, exclude self, and number 20', () => {
  assert.equal(PEERS.length, CELLS);
  for (let i = 0; i < CELLS; i++) {
    const peers = PEERS[i];
    assert.equal(peers.length, 20, `cell ${i}`);
    assert.ok(!peers.includes(i));
    for (const p of peers) assert.ok(PEERS[p].includes(i), `${i} -> ${p} not symmetric`);
  }
});

test('row/col/box indexing agrees with the unit lists', () => {
  for (let i = 0; i < CELLS; i++) {
    assert.equal(cellIndex(rowOf(i), colOf(i)), i);
    assert.ok(UNITS[18 + boxOf(i)].includes(i));
  }
  assert.equal(boxOf(cellIndex(0, 0)), 0);
  assert.equal(boxOf(cellIndex(4, 4)), 4);
  assert.equal(boxOf(cellIndex(8, 8)), 8);
  assert.equal(boxOf(cellIndex(3, 6)), 5);
});

test('parsePuzzle accepts digits and dots, rejects wrong lengths', () => {
  assert.equal(CLASSIC.length, CELLS);
  const grid = parsePuzzle(CLASSIC);
  assert.equal(grid.length, CELLS);
  assert.equal(grid[0], 5);
  assert.equal(grid[2], EMPTY);
  assert.equal(parsePuzzle(CLASSIC.replace(/\./g, '0'))[2], EMPTY, '0 also means empty');
  assert.throws(() => parsePuzzle('123'), RangeError);
  assert.throws(() => parsePuzzle('.'), RangeError);
});

test('formatGrid round-trips a parse', () => {
  assert.equal(formatGrid(parsePuzzle(CLASSIC)), CLASSIC);
  assert.equal(formatGrid(parsePuzzle(CLASSIC.replace(/\./g, '0'))), CLASSIC);
});

test('givenMask marks the clues', () => {
  const grid = parsePuzzle(CLASSIC);
  const mask = givenMask(grid);
  let clues = 0;
  for (let i = 0; i < CELLS; i++) {
    assert.equal(mask[i], grid[i] === EMPTY ? 0 : 1);
    clues += mask[i];
  }
  assert.equal(clues, 30);
});

test('candidatesFor excludes every peer digit', () => {
  const grid = parsePuzzle(CLASSIC);
  // (0,2): row 0 holds 5/3/7, column 2 holds 8, box 0 adds 6 and 9
  const mask = candidatesFor(grid, cellIndex(0, 2));
  assert.deepEqual(digitsOf(mask), [1, 2, 4]);
  assert.equal(mask & ~ALL_DIGITS, 0, 'a mask only ever holds digits 1-9');
  assert.equal(candidatesFor(grid, cellIndex(0, 0)), 0, 'filled cells have no candidates');
});

test('candidatesFor on an empty board offers all nine digits', () => {
  const grid = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) assert.equal(candidatesFor(grid, i), ALL_DIGITS);
});

test('findConflicts flags both cells of a duplicate and nothing else', () => {
  const grid = parsePuzzle(CLASSIC);
  assert.equal(conflictCount(grid), 0, 'a legal partial grid has no conflicts');

  grid[cellIndex(0, 2)] = 5; // row 0 now holds 5 twice
  const flags = findConflicts(grid);
  assert.equal(flags[cellIndex(0, 0)], 1);
  assert.equal(flags[cellIndex(0, 2)], 1);
  assert.equal(conflictCount(grid), 2);

  // a box duplicate is caught even when row and column are clean
  const clean = parsePuzzle(CLASSIC);
  clean[cellIndex(1, 1)] = 5; // box 0 already holds 5 at (0,0)
  const boxFlags = findConflicts(clean);
  assert.equal(boxFlags[cellIndex(1, 1)], 1);
  assert.equal(boxFlags[cellIndex(0, 0)], 1);
});
test('findConflicts flags all three occurrences of a digit', () => {
  const grid = new Uint8Array(CELLS);
  grid[cellIndex(0, 0)] = 7;
  grid[cellIndex(0, 4)] = 7;
  grid[cellIndex(0, 8)] = 7;
  const flags = findConflicts(grid);
  assert.deepEqual([flags[cellIndex(0, 0)], flags[cellIndex(0, 4)], flags[cellIndex(0, 8)]], [1, 1, 1]);
});

test('isFull and isSolved describe the grid', () => {
  const grid = parsePuzzle(CLASSIC);
  assert.equal(isFull(grid), false);
  assert.equal(isSolved(grid), false);

  const full = parsePuzzle(CLASSIC_SOLUTION);
  assert.equal(isFull(full), true);
  assert.equal(isSolved(full), true);

  full[cellIndex(8, 8)] = full[cellIndex(8, 7)]; // still full, now a clash
  assert.equal(isFull(full), true);
  assert.equal(isSolved(full), false);
});

test('violatesPeers sees row, column and box clashes', () => {
  const grid = parsePuzzle(CLASSIC);
  assert.equal(violatesPeers(grid, cellIndex(0, 2), 5), true, 'row clash');
  assert.equal(violatesPeers(grid, cellIndex(0, 2), 7), true, 'row clash at (0,4)');
  assert.equal(violatesPeers(grid, cellIndex(0, 2), 8), true, 'column clash with (2,2)');
  assert.equal(violatesPeers(grid, cellIndex(0, 2), 6), true, 'box clash with (1,0)');
  assert.equal(violatesPeers(grid, cellIndex(0, 2), 1), false, '1 is legal here');
  assert.equal(violatesPeers(grid, cellIndex(5, 5), 1), false, '(5,5) is free of 1');
});

test('pruneNotes clears the placed cell and the digit from peers', () => {
  const notes = new Uint16Array(CELLS);
  notes.fill(ALL_DIGITS);
  pruneNotes(notes, cellIndex(4, 4), 5);
  assert.equal(notes[cellIndex(4, 4)], 0);
  for (const peer of PEERS[cellIndex(4, 4)]) assert.equal(notes[peer] & (1 << 5), 0);
  assert.equal(notes[cellIndex(0, 8)] & (1 << 5), 1 << 5, 'a non-peer keeps its mark');
});

test('bitCount and digitsOf agree', () => {
  assert.equal(bitCount(0), 0);
  assert.equal(bitCount(ALL_DIGITS), 9);
  assert.equal(bitCount(0b10010), 2);
  assert.deepEqual(digitsOf(0b10010), [1, 4]);
  assert.deepEqual(digitsOf(0), []);
  assert.equal(digitsOf(ALL_DIGITS).length, 9);
});

test('formatTime renders m:ss and h:mm:ss', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(9_500), '0:09');
  assert.equal(formatTime(65_000), '1:05');
  assert.equal(formatTime(3_599_000), '59:59');
  assert.equal(formatTime(3_600_000), '1:00:00');
  assert.equal(formatTime(7_325_000), '2:02:05');
  assert.equal(formatTime(-5), '0:00');
});
