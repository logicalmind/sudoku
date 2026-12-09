import test from 'node:test';
import assert from 'node:assert/strict';

import { CELLS, EMPTY, PEERS, digitsOf, parsePuzzle } from '../js/engine.js';
import { Game, HINT_LIMIT } from '../js/game.js';
import { PUZZLES } from '../js/puzzles.js';

/** A fixed clock so timer maths is deterministic. */
function clock(start = 1_000_000) {
  const state = { now: start };
  return { now: () => state.now, advance: (ms) => (state.now += ms), state };
}

const [PUZZLE, SOLUTION] = PUZZLES.easy[0];

function newGame(spec = {}) {
  const c = clock();
  return { game: new Game({ puzzle: PUZZLE, solution: SOLUTION, key: 'easy:0', difficulty: 'easy', now: c.now, ...spec }), clock: c };
}

/** Plays the solution into a fresh game (returns the game). */
function solveOut(game) {
  for (let i = 0; i < CELLS; i++) if (!game.isGiven(i)) game.input(i, game.solution[i]);
  return game;
}

test('a new game starts playing with clues loaded and no player values', () => {
  const { game } = newGame();
  assert.equal(game.status, 'playing');
  assert.equal(game.mistakes, 0);
  assert.equal(game.hints, 0);
  assert.equal(game.canUndo(), false);
  for (let i = 0; i < CELLS; i++) {
    if (game.isGiven(i)) assert.equal(game.valueAt(i), parsePuzzle(PUZZLE)[i]);
    else assert.equal(game.valueAt(i), EMPTY);
  }
});

test('input fills a cell, records a mistake against the solution, and blocks givens', () => {
  const { game } = newGame();
  const open = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  const wrong = game.solution[open] === 1 ? 2 : 1;

  const bad = game.input(open, wrong);
  assert.equal(bad.changed, true);
  assert.equal(bad.mistake, true);
  assert.equal(game.mistakes, 1, 'a wrong fill is counted once');

  const repeat = game.input(open, wrong);
  assert.equal(repeat.changed, false, 'the same digit again is a no-op');
  assert.equal(game.mistakes, 1, 'and does not double-count');

  const good = game.input(open, game.solution[open]);
  assert.equal(good.changed, true);
  assert.equal(good.mistake, false);

  const given = [...Array(CELLS).keys()].find((i) => game.isGiven(i));
  assert.equal(game.input(given, 5).changed, false, 'clues are immutable');
  assert.equal(game.mistakes, 1);
});

test('mistakes stay accurate when a wrong value is undone and cleared', () => {
  const { game } = newGame();
  const open = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  game.input(open, game.solution[open] === 1 ? 2 : 1);
  assert.equal(game.mistakes, 1);
  game.undo();
  assert.equal(game.valueAt(open), EMPTY);
  assert.equal(game.mistakes, 1, 'undo restores the board, not the mistake counter');
});

test('mistake accounting across undo and redo: a re-entry charges again, a redo replays free', () => {
  // the suite pinned "undo restores the board, not the counter" but never
  // exercised redo: the accounting must stay one charge per wrong *entry*,
  // so replaying an already-charged fill is free and a fresh entry is not
  const { game } = newGame();
  const open = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  const wrong = game.solution[open] === 1 ? 2 : 1;

  game.input(open, wrong);
  assert.equal(game.mistakes, 1);

  game.undo();
  assert.equal(game.redo(), true, 'redo re-applies the wrong fill');
  assert.equal(game.valueAt(open), wrong);
  assert.equal(game.mistakes, 1, 'a replayed fill was already charged when first played');

  game.undo();
  game.input(open, wrong);
  assert.equal(game.mistakes, 2, 'a fresh wrong entry after an undo is charged again');
});

test('notes mode toggles marks, never fills, and never counts a mistake', () => {
  const { game } = newGame();
  game.toggleNotesMode();
  const open = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  assert.equal(game.input(open, 4).changed, true);
  assert.equal(game.notesAt(open) & (1 << 4), 1 << 4);
  assert.equal(game.valueAt(open), EMPTY);
  assert.equal(game.mistakes, 0);

  // the same digit again removes just that mark
  assert.equal(game.input(open, 4).changed, true);
  assert.equal(game.notesAt(open) & (1 << 4), 0, 'the mark toggled off');
  assert.equal(game.valueAt(open), EMPTY, 'toggling off never fills the cell');
  assert.equal(game.mistakes, 0);

  // only that mark moves; its neighbours stay put
  game.input(open, 2);
  game.input(open, 6);
  game.input(open, 2);
  assert.deepEqual(digitsOf(game.notesAt(open)), [6]);
  game.input(open, 2);
  assert.deepEqual(digitsOf(game.notesAt(open)), [2, 6], 'and it can go back on');
  assert.equal(game.undo(), true);
  assert.deepEqual(digitsOf(game.notesAt(open)), [6], 'undo re-adds the toggled mark');

  // notes are dropped where the digit lands
  game.toggleNotesMode();
  const peer = PEERS[open].find((p) => !game.isGiven(p) && (game.notesAt(p) & (1 << 4)) === 0);
  game.notes[peer] |= 1 << 4;
  game.input(open, game.solution[open] === 4 ? 5 : game.solution[open]);
  assert.equal(game.notesAt(open), 0, 'the filled cell loses its own notes');
});

test('notes cannot exist in a filled cell', () => {
  const { game } = newGame();
  const open = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  game.input(open, game.solution[open]);
  game.toggleNotesMode();
  assert.equal(game.input(open, 3).changed, false);
});

test('erase removes a value first, then notes', () => {
  const { game } = newGame();
  const open = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  game.input(open, game.solution[open]);
  game.notes[open] = 0b10010;
  assert.equal(game.erase(open).changed, true);
  assert.equal(game.valueAt(open), EMPTY);
  assert.equal(game.notesAt(open), 0b10010, 'value removal keeps notes');
  assert.equal(game.erase(open).changed, true);
  assert.equal(game.notesAt(open), 0);
  assert.equal(game.erase(open).changed, false, 'nothing left to erase');
  const given = [...Array(CELLS).keys()].find((i) => game.isGiven(i));
  assert.equal(game.erase(given).changed, false);
});

test('undo/redo restores board and notes, and clears redo on a new move', () => {
  const { game } = newGame();
  const a = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  const isolated = [...Array(CELLS).keys()].find((i) => !game.isGiven(i) && !PEERS[i].includes(a));

  game.toggleNotesMode();
  game.input(a, 7); // a note, so undo must restore the overlay too
  game.toggleNotesMode();
  game.input(isolated, game.solution[isolated]);

  assert.equal(game.undo(), true);
  assert.equal(game.valueAt(isolated), EMPTY, 'undo removes the fill');
  assert.equal(game.notesAt(a) & (1 << 7), 1 << 7, 'the earlier note survives');
  assert.equal(game.undo(), true);
  assert.equal(game.notesAt(a), 0, 'undo removes the note');
  assert.equal(game.undo(), false, 'history is exhausted');

  assert.equal(game.redo(), true);
  assert.equal(game.notesAt(a) & (1 << 7), 1 << 7, 'redo restores the note');
  assert.equal(game.redo(), true);
  assert.equal(game.valueAt(isolated), game.solution[isolated], 'redo restores the fill');
  assert.equal(game.canRedo(), false);

  game.input(a, game.solution[a]);
  assert.equal(game.canRedo(), false, 'a new move invalidates the redo stack');
  assert.equal(game.redo(), false);
});

test('a backwards clock step cannot produce a negative time', () => {
  const { game, clock: c } = newGame();
  c.advance(30_000);
  c.state.now -= 130_000; // NTP / DST / manual edit jumps the wall clock back
  assert.equal(game.elapsedMs(), 0, 'elapsed time floors at zero');
  game.pause();
  assert.ok(game.accumulated >= 0, 'pausing does not bank negative time');
  game.start();
  c.advance(10_000);
  assert.equal(game.elapsedMs(), 10_000, 'the clock keeps running after the jump');
});

test('undo and redo are frozen behind the pause veil', () => {
  const { game } = newGame();
  const open = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  game.input(open, game.solution[open]);
  const board = String.fromCharCode(...game.grid);

  game.pause();
  assert.equal(game.undo(), false, 'no undoing while the board is hidden');
  assert.equal(String.fromCharCode(...game.grid), board, 'the board is untouched');

  game.start();
  assert.equal(game.undo(), true, 'history works again once resumed');
  const undone = String.fromCharCode(...game.grid);
  game.pause();
  assert.equal(game.redo(), false, 'no redoing behind the veil either');
  assert.equal(String.fromCharCode(...game.grid), undone, 'the redo left the board alone');
});

test('clearDigit wipes player values but keeps clues', () => {
  const { game } = newGame();
  const digit = 3;
  const open = [...Array(CELLS).keys()].filter((i) => !game.isGiven(i) && game.solution[i] === digit).slice(0, 2);
  for (const i of open) game.input(i, digit);
  const clueCountBefore = [...Array(CELLS).keys()].filter((i) => game.isGiven(i) && game.valueAt(i) === digit).length;
  assert.equal(game.clearDigit(digit).changed, true);
  for (const i of open) assert.equal(game.valueAt(i), EMPTY);
  const clueCountAfter = [...Array(CELLS).keys()].filter((i) => game.isGiven(i) && game.valueAt(i) === digit).length;
  assert.equal(clueCountAfter, clueCountBefore);
  game.undo();
  for (const i of open) assert.equal(game.valueAt(i), digit, 'clearDigit is one undo step');
});

test('clearDigit rejects anything but a real digit', () => {
  const { game } = newGame();
  for (const junk of [0, -3, 10, 2.5, '3', undefined]) {
    assert.equal(game.clearDigit(junk).changed, false, `${String(junk)} is not a digit`);
  }
  assert.equal(game.undoStack.length, 0, 'rejected calls push no undo snapshots');
});

test('the clock accumulates only while playing', () => {
  const { game, clock: c } = newGame();
  game.pause();
  c.advance(60_000);
  assert.equal(game.elapsedMs(), 0, 'time away while paused is free');
  game.start();
  c.advance(10_000);
  assert.equal(game.elapsedMs(), 10_000);
  game.pause();
  c.advance(120_000);
  assert.equal(game.elapsedMs(), 10_000);
  game.start();
  c.advance(5_000);
  assert.equal(game.elapsedMs(), 15_000, 'pauses compose');
});

test('pause freezes the clock and the board until resume', () => {
  const { game, clock: c } = newGame();
  const open = [...Array(CELLS).keys()].filter((i) => !game.isGiven(i));
  game.start();
  c.advance(2_000);
  game.pause();
  assert.equal(game.status, 'paused');
  c.advance(90_000);
  assert.equal(game.elapsedMs(), 2_000, 'time away while paused is free');
  assert.equal(game.input(open[0], game.solution[open[0]]).changed, false, 'no input through the veil');
  assert.equal(game.hint().changed, false, 'no hints while paused');
  assert.equal(game.erase(open[0]).changed, false);

  game.togglePause();
  assert.equal(game.status, 'playing');
  c.advance(3_000);
  assert.equal(game.elapsedMs(), 5_000, 'the clock picks up where it stopped');
  assert.equal(game.input(open[0], game.solution[open[0]]).changed, true);
});

test('hint reveals the selected cell, respects its limit, and prunes notes', () => {
  const { game } = newGame();
  const open = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  game.select(open);
  game.notes[open] = 0b1111111110;
  const result = game.hint();
  assert.equal(result.changed, true);
  assert.equal(game.valueAt(open), game.solution[open]);
  assert.equal(game.notesAt(open), 0);
  assert.equal(result.remaining, HINT_LIMIT - 1);
  assert.equal(game.mistakes, 0, 'a hint is never a mistake');

  // further hints walk on to fresh cells instead of repeating the first
  game.hint();
  const third = game.hint();
  assert.equal(game.hints, HINT_LIMIT);
  assert.equal(third.remaining, 0);
  assert.equal(game.hint().changed, false, 'hints run out');
  assert.equal(game.valueAt(open), game.solution[open], 'the first hint persists');
  assert.notEqual(third.cell, open, 'each hint lands on a different cell');

  game.undo();
  assert.equal(game.valueAt(third.cell), EMPTY, 'the last hint can be undone');
  assert.equal(game.hints, HINT_LIMIT, 'undo restores the board, not the hint budget');
});

test('hint prefers the selected cell but repairs a wrong one elsewhere', () => {
  const { game } = newGame();
  const open = [...Array(CELLS).keys()].filter((i) => !game.isGiven(i));
  const [first, second] = open;

  game.select(first); // empty: a hint fills the selection itself
  assert.equal(game.hint().cell, first);
  assert.equal(game.valueAt(first), game.solution[first]);

  // selection is now correct, so the hint goes to the cell the player broke
  game.input(second, game.solution[second] === 1 ? 2 : 1);
  game.select(first);
  const result = game.hint();
  assert.equal(result.cell, second, 'a known-bad cell takes priority');
  assert.equal(game.valueAt(second), game.solution[second]);
});

test('wrongCells and conflicts report the two ways a board can be wrong', () => {
  const { game } = newGame();
  const cell = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  const row = Math.floor(cell / 9);

  // a clue in the same row: copying its digit is both a rule clash and wrong
  const clueCell = [...Array(9).keys()].map((c) => row * 9 + c).find((c) => c !== cell && game.isGiven(c));
  game.input(cell, game.valueAt(clueCell));
  assert.equal(game.conflicts()[cell], 1, 'duplicate in the row');
  assert.equal(game.wrongCells()[cell], 1);

  game.erase(cell);
  // a digit no peer holds yet: legal, but still wrong if it is not the solution
  const legalButWrong = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(
    (d) => d !== game.solution[cell] && !PEERS[cell].some((p) => game.valueAt(p) === d),
  );
  game.input(cell, legalButWrong);
  assert.equal(game.conflicts()[cell], 0, 'no rule clash');
  assert.equal(game.wrongCells()[cell], 1, 'still wrong against the solution');

  game.input(cell, game.solution[cell]);
  assert.equal(game.conflicts()[cell], 0);
  assert.equal(game.wrongCells()[cell], 0, 'the right digit clears both');
});

test('digitCounts and remainingFor track the digit pad', () => {
  const { game } = newGame();
  const target = 5;
  assert.equal(game.remainingFor(target) <= 9, true);
  const open = [...Array(CELLS).keys()].filter((i) => !game.isGiven(i) && game.solution[i] === target);
  const before = game.remainingFor(target);
  game.input(open[0], target);
  assert.equal(game.remainingFor(target), before - 1);
  const counts = game.digitCounts();
  let placed = 0;
  for (let i = 0; i < CELLS; i++) if (game.valueAt(i) === target) placed++;
  assert.equal(counts[target], placed);
});

test('filling the board with the solution wins and freezes the clock', () => {
  const { game, clock: c } = newGame();
  const order = [...Array(CELLS).keys()].filter((i) => !game.isGiven(i));
  for (const i of order) {
    game.input(i, game.solution[i]);
    c.advance(1000);
  }
  assert.equal(game.status, 'won');
  const frozen = game.elapsedMs();
  assert.ok(frozen > 0);
  c.advance(600_000);
  assert.equal(game.elapsedMs(), frozen, 'the clock stops on the win');

  // a won board ignores further play
  const open = order[0];
  assert.equal(game.undo(), false, 'no undoing a finished game');
  assert.equal(game.status, 'won');
  assert.equal(game.input(open, 3).changed, false);
  assert.equal(game.hint().changed, false);
});

test('a complete but incorrect board is not a win', () => {
  const { game } = newGame();
  const free = [...Array(CELLS).keys()].filter((i) => !game.isGiven(i));
  for (const i of free) game.input(i, game.solution[i]);
  assert.equal(game.status, 'won');

  const last = free[free.length - 1];
  game.status = 'playing';
  game.grid[last] = game.solution[last] === 1 ? 2 : 1;
  assert.equal(game.isComplete(), false, 'the swapped digit clashes in its row');
  assert.equal(game.matchesSolution(), false);
  assert.equal(game.checkWin(), false);
  assert.equal(game.status, 'playing');
});

test('toJSON/fromJSON round-trips a mid-game save, frozen', () => {
  const { game, clock: c } = newGame();
  const open = [...Array(CELLS).keys()].filter((i) => !game.isGiven(i));
  game.select(open[2]);
  game.toggleNotesMode();
  game.input(open[0], 6);
  game.input(open[1], 7);
  game.toggleNotesMode();
  game.input(open[3], game.solution[open[3]] === 1 ? 2 : 1); // a mistake
  c.advance(45_000);
  game.pause();

  const data = JSON.parse(JSON.stringify(game.toJSON()));
  const restored = Game.fromJSON(data, { puzzle: PUZZLE, solution: SOLUTION, now: clock().now });
  assert.ok(restored);
  assert.equal(restored.key, 'easy:0');
  assert.deepEqual(Array.from(restored.grid), Array.from(game.grid));
  assert.deepEqual(Array.from(restored.notes), Array.from(game.notes));
  assert.equal(restored.mistakes, game.mistakes);
  assert.equal(restored.hints, game.hints);
  assert.equal(restored.elapsedMs(), game.elapsedMs());
  assert.equal(restored.selected, open[2]);
  assert.equal(restored.notesMode, false);
  assert.equal(restored.status, 'paused', 'a save resumes paused');
  assert.equal(restored.canUndo(), false, 'history is not serialised');

  assert.equal(Game.fromJSON(null, { puzzle: PUZZLE, solution: SOLUTION }), null);
  assert.equal(Game.fromJSON({ v: 2 }, { puzzle: PUZZLE, solution: SOLUTION }), null);
});

test('fromJSON rejects a save whose grid contradicts the puzzle clues', () => {
  const { game } = newGame();
  const open = [...Array(CELLS).keys()].find((i) => !game.isGiven(i));
  const clue = [...Array(CELLS).keys()].find((i) => game.isGiven(i));
  game.input(open, game.solution[open]);

  const data = JSON.parse(JSON.stringify(game.toJSON()));
  assert.ok(Game.fromJSON(data, { puzzle: PUZZLE, solution: SOLUTION }));

  // a clue cell holding a different digit means the save is for another puzzle
  const otherDigit = game.puzzle[clue] === 9 ? 8 : game.puzzle[clue] + 1;
  data.grid = data.grid.slice(0, clue) + String(otherDigit) + data.grid.slice(clue + 1);
  assert.equal(
    Game.fromJSON(data, { puzzle: PUZZLE, solution: SOLUTION }),
    null,
    'a grid that overwrites a clue is not this puzzle',
  );
});

test('a save cannot declare itself won; the win is re-derived from the board', () => {
  const { game } = newGame();
  const data = JSON.parse(JSON.stringify(game.toJSON()));

  // hand-edited: status claims won, but the board is just the bare clues
  data.status = 'won';
  const faked = Game.fromJSON(data, { puzzle: PUZZLE, solution: SOLUTION, now: clock().now });
  assert.ok(faked);
  assert.equal(faked.status, 'paused', 'a bare board is not a win, whatever the save says');

  // and a genuine win round-trips as won
  const won = solveOut(game);
  assert.equal(won.status, 'won');
  const honest = Game.fromJSON(won.toJSON(), { puzzle: PUZZLE, solution: SOLUTION, now: clock().now });
  assert.equal(honest.status, 'won', 'a board that really matches the solution still wins');
});

test('fromJSON survives garbage and rejects a mismatched board length', () => {
  const restored = Game.fromJSON(
    { v: 1, grid: 'nonsense', notes: ['x', null], mistakes: 'abc', hints: -3, accumulated: 'NaN', selected: 999 },
    { puzzle: PUZZLE, solution: SOLUTION },
  );
  assert.ok(restored);
  assert.deepEqual(Array.from(restored.grid), Array.from(parsePuzzle(PUZZLE)), 'bad grid falls back to clues');
  assert.equal(restored.mistakes, 0);
  assert.equal(restored.hints, 0);
  assert.equal(restored.elapsedMs(), 0);
  assert.equal(restored.selected, -1, 'an out-of-range selection is dropped');
  assert.equal(restored.notesAt(0), 0);
});

const openCells = (game) => [...Array(CELLS).keys()].filter((i) => !game.isGiven(i));

/** A game with the lock armed on `digit`; `notes` picks stamping or filling. */
function lockedGame(digit, { notes = true } = {}) {
  const { game, clock } = newGame();
  game.notesMode = notes;
  game.toggleNumberLock();
  game.chooseLockedDigit(digit);
  return { game, clock };
}

test('arming the number lock leaves notes mode alone and waits for a digit', () => {
  const { game } = newGame();
  assert.equal(game.lockActive(), false);
  assert.equal(game.toggleNumberLock(), true);
  assert.equal(game.notesMode, false, 'the lock stands on its own: notes off means it fills');
  assert.equal(game.lockActive(), false, 'armed but no digit chosen yet');
  assert.equal(game.chooseLockedDigit(4), true);
  assert.equal(game.lockActive(), true);
  assert.equal(game.chooseLockedDigit(0), false, 'not a digit');
  assert.equal(game.chooseLockedDigit('7'), false, 'not a number');
  assert.equal(game.lockedDigit, 4, 'a rejected choice keeps the armed digit');
});

test('releasing the lock clears the selection, arming it keeps one', () => {
  const { game } = newGame();
  const [a] = openCells(game);
  game.select(a);
  game.toggleNumberLock();
  assert.equal(game.selected, a, 'arming the lock is not a reason to lose your place');
  assert.equal(game.toggleNumberLock(), false);
  assert.equal(game.selected, -1, 'the next digit must not land on the cell left over from the lock');
  game.select(a);
  game.chooseLockedDigit(5);
  game.toggleNumberLock();
  assert.equal(game.lockActive(), true);
  assert.equal(game.selected, a);
});

test('with the lock live, board input stamps the locked digit whatever was asked for', () => {
  const { game } = lockedGame(3);
  const [a, b] = openCells(game);
  assert.deepEqual(game.input(a, 8), { changed: true }, 'the pressed digit is ignored');
  assert.equal(game.notesAt(a), 1 << 3);
  assert.equal(game.grid[a], EMPTY, 'the lock never fills');
  assert.equal(game.mistakes, 0, 'a pencil mark is never a mistake');
  assert.deepEqual(game.input(a, 3), { changed: true, noteRemoved: true }, 'a second tap lifts the mark');
  assert.equal(game.notesAt(a), 0);
  game.input(b, 5); // 5 is ignored too: the locked 3 is what lands
  game.chooseLockedDigit(7);
  game.input(b, 5);
  assert.equal(game.notesAt(b), (1 << 3) | (1 << 7), 'switching digits leaves the earlier mark');
});

test('notes mode reports which toggle removed a mark and which added one', () => {
  const { game } = newGame();
  const [a] = openCells(game);
  game.toggleNotesMode();
  assert.deepEqual(game.input(a, 4), { changed: true }, 'an added mark reports no removal');
  assert.deepEqual(game.input(a, 4), { changed: true, noteRemoved: true }, 'lifting a mark says so');

  // the lock substitutes its digit before the notes branch, so it must report
  // the same way: the player still watched a mark disappear
  const { game: locked } = lockedGame(3);
  const [b] = openCells(locked);
  assert.deepEqual(locked.input(b, 8), { changed: true }, 'a locked stamp is still just an add');
  assert.deepEqual(locked.input(b, 8), { changed: true, noteRemoved: true }, 'the locked path reports the lift identically');
});

test('erase reports note removal only when notes were wiped from an empty cell', () => {
  const { game } = newGame();
  const [a] = openCells(game);
  game.input(a, game.solution[a]);
  game.notes[a] = 1 << 4;
  assert.deepEqual(game.erase(a), { changed: true }, 'a value wipe stays quiet about notes');
  assert.deepEqual(game.erase(a), { changed: true, noteRemoved: true }, 'the note wipe announces itself');
  assert.deepEqual(game.erase(a), { changed: false }, 'an empty empty cell has nothing to report');
  const given = [...Array(CELLS).keys()].find((i) => game.isGiven(i));
  assert.deepEqual(game.erase(given), { changed: false }, 'clues ignore erase');
  assert.deepEqual(game.erase(-1), { changed: false }, 'and so does no selection at all');
  game.notes[a] = 1 << 4;
  game.pause();
  assert.deepEqual(game.erase(a), { changed: false }, 'the veil blocks the wipe before it can report one');
});

test('clearSelection lets go of the square and survives a save round-trip', () => {
  const { game } = newGame();
  const [a] = openCells(game);
  game.toggleNotesMode();
  game.toggleNumberLock();
  game.chooseLockedDigit(5);
  game.select(a);
  game.clearSelection();
  assert.equal(game.selected, -1, 'the square is let go');
  assert.equal(game.notesMode, true, 'clearing the selection leaves the modes alone');
  assert.equal(game.numberLock, true, 'and the lock intact');

  const data = JSON.parse(JSON.stringify(game.toJSON()));
  const restored = Game.fromJSON(data, { puzzle: PUZZLE, solution: SOLUTION, now: clock().now });
  assert.ok(restored);
  assert.equal(restored.selected, -1, 'an empty selection round-trips as empty');
  assert.equal(restored.notesMode, true);
  assert.equal(restored.numberLock, true);

  // status-guarded like select(): the frozen board keeps its square
  game.select(a);
  game.pause();
  game.clearSelection();
  assert.equal(game.selected, a, 'the veil freezes clearing along with everything else');
});

test('a locked stamp respects the board: givens, filled cells and a paused game', () => {
  const { game } = lockedGame(6);
  const given = [...Array(CELLS).keys()].find((i) => game.isGiven(i));
  assert.deepEqual(game.input(given, 6), { changed: false });
  const [a, b] = openCells(game);
  game.notesMode = false; // fill it for real, then set notes back on
  game.input(a, game.solution[a]);
  game.notesMode = true;
  assert.deepEqual(game.input(a, 6), { changed: false }, 'no notes in a filled cell');
  game.pause();
  assert.deepEqual(game.input(b, 6), { changed: false }, 'the veil blocks the stamp too');
});

test('undo rolls back a locked stamp without touching the lock', () => {
  const { game } = lockedGame(2);
  const [a] = openCells(game);
  game.input(a, 2);
  assert.equal(game.canUndo(), true);
  assert.equal(game.undo(), true);
  assert.equal(game.notesAt(a), 0);
  assert.equal(game.lockActive(), true);
  assert.equal(game.lockedDigit, 2, 'the armed digit survives undo');
});

test('with notes off, the lock fills cells with the locked digit', () => {
  const probe = newGame().game;
  const right = openCells(probe).find((i) => probe.solution[i] === 5);
  const wrong = openCells(probe).find((i) => probe.solution[i] !== 5);
  const { game } = lockedGame(5, { notes: false });
  assert.deepEqual(game.input(right, 9), { changed: true, mistake: false }, 'the pressed digit is ignored');
  assert.equal(game.valueAt(right), 5);
  assert.deepEqual(game.input(wrong, 9), { changed: true, mistake: true }, 'a locked fill is judged like any fill');
  assert.equal(game.valueAt(wrong), 5);
  assert.equal(game.mistakes, 1);
});

test('a locked fill replaces a different value, and a repeat tap is a no-op', () => {
  const { game } = lockedGame(4, { notes: false });
  const [a] = openCells(game);
  game.input(a, 4);
  assert.equal(game.valueAt(a), 4);
  assert.deepEqual(game.input(a, 7), { changed: false }, 're-tapping the same value never destroys it');
  const [b] = openCells(game).filter((i) => i !== a);
  game.chooseLockedDigit(8);
  game.input(b, 1); // the pad's 1 is ignored: 8 is what lands
  assert.equal(game.valueAt(b), 8);
  game.chooseLockedDigit(4);
  game.input(b, 1);
  assert.equal(game.valueAt(b), 4, 'another locked digit overwrites the value');
});

test('a locked fill clears the cell and prunes the digit from its peers', () => {
  const { game } = lockedGame(6, { notes: false });
  const [a] = openCells(game);
  game.notesMode = true;
  game.input(a, 6);
  game.notes[a] = (1 << 6) | (1 << 2);
  for (const peer of PEERS[a]) if (!game.isGiven(peer) && peer !== a) game.notes[peer] = (1 << 6) | (1 << 3);
  game.notesMode = false;
  game.input(a, 6);
  assert.equal(game.valueAt(a), 6);
  assert.equal(game.notesAt(a), 0, 'a filled cell holds no notes at all');
  for (const peer of PEERS[a]) {
    if (game.isGiven(peer) || peer === a) continue;
    assert.equal(game.notesAt(peer), 1 << 3, `peer ${peer} lost only the filled digit`);
  }
});

test('notes mode and the lock are independent: n flips one, shift+n the other', () => {
  const probe = newGame().game;
  const nine = openCells(probe).find((i) => probe.solution[i] === 9);
  const { game } = lockedGame(9);
  assert.equal(game.toggleNotesMode(), false, 'notes off, the lock holds and starts filling');
  assert.equal(game.numberLock, true);
  assert.equal(game.lockActive(), true);
  assert.equal(game.lockedDigit, 9);
  assert.deepEqual(game.input(nine, 9), { changed: true, mistake: false });
  assert.equal(game.valueAt(nine), 9, 'the same tap now fills');
  assert.equal(game.toggleNotesMode(), true, 'notes back on, still locked, back to stamping');
  const [b] = openCells(game).filter((i) => i !== nine);
  game.input(b, 9);
  assert.equal(game.notesAt(b), 1 << 9);
  assert.equal(game.valueAt(b), EMPTY);
  assert.equal(game.toggleNumberLock(), false, 'releasing the lock leaves notes mode alone');
  assert.equal(game.notesMode, true);
});

test('a lock with no digit chosen never hijacks input', () => {
  const { game } = newGame();
  game.numberLock = true;
  game.lockedDigit = 0; // storage could hand back either pairing
  const [a] = openCells(game);
  assert.deepEqual(game.input(a, game.solution[a]), { changed: true, mistake: false });
  assert.equal(game.valueAt(a), game.solution[a]);
  assert.equal(game.notesAt(a), 0);
});

test('the number lock survives a save round-trip with or without notes', () => {
  for (const notes of [true, false]) {
    const { game, clock: c } = lockedGame(4, { notes });
    const [a] = openCells(game);
    game.input(a, 1);
    game.pause();
    const restored = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())), { puzzle: PUZZLE, solution: SOLUTION, now: c.now });
    assert.equal(restored.numberLock, true);
    assert.equal(restored.lockedDigit, 4);
    assert.equal(restored.notesMode, notes);
    assert.equal(restored.lockActive(), true);
    assert.deepEqual(Array.from(restored.notes), Array.from(game.notes));
  }

  const junk = Game.fromJSON({ v: 1, numberLock: true, lockedDigit: 42 }, { puzzle: PUZZLE, solution: SOLUTION });
  assert.equal(junk.lockedDigit, 0, 'a digit outside 1-9 is dropped');
  assert.equal(junk.lockActive(), false);
});

test('selection and the mode toggles freeze behind the pause veil', () => {
  const { game } = newGame();
  const [a, b] = openCells(game);
  game.select(a);
  game.input(a, game.solution[a]);
  game.pause();

  assert.equal(game.toggleNotesMode(), false, 'notes mode stays as it was');
  assert.equal(game.notesMode, false);
  assert.equal(game.toggleNumberLock(), false, 'the lock cannot be armed through the veil');
  assert.equal(game.numberLock, false);
  assert.equal(game.chooseLockedDigit(4), false, 'no digit is armed either');
  assert.equal(game.lockedDigit, 0);
  game.select(b);
  assert.equal(game.selected, a, 'the selection is frozen with the board');

  game.togglePause();
  assert.equal(game.status, 'playing');
  game.select(b);
  assert.equal(game.selected, b, 'selection moves again once resumed');
  assert.equal(game.toggleNotesMode(), true);
  assert.equal(game.toggleNumberLock(), true);
  assert.equal(game.chooseLockedDigit(4), true);
  assert.equal(game.lockedDigit, 4);
});

test('the stopped sentinel keeps t = 0 a live instant, and pause never starts a clock', () => {
  // a clock whose epoch is 0: with 0 as the "stopped" marker, start() would set
  // runFrom = 0, read back as stopped, and the timer would never move
  const c = clock(0);
  const game = new Game({ puzzle: PUZZLE, solution: SOLUTION, key: 'easy:0', now: c.now });
  assert.equal(game.runFrom, -1, 'an untouched game holds no run');
  game.start();
  assert.equal(game.runFrom, 0, 't = 0 is a legal instant to start from');
  c.advance(7_000);
  assert.equal(game.elapsedMs(), 7_000, 'the clock runs from the epoch');

  // a fresh game that was never started: pausing it hides the board, it does
  // not open a timed run the player never began
  const idle = newGame();
  idle.clock.advance(30_000);
  idle.game.togglePause();
  assert.equal(idle.game.status, 'paused');
  idle.clock.advance(60_000);
  assert.equal(idle.game.elapsedMs(), 0, 'no time accrues on a game that never started');
  idle.game.togglePause();
  assert.equal(idle.game.status, 'playing', 'resuming from the veil begins the run');
  idle.clock.advance(4_000);
  assert.equal(idle.game.elapsedMs(), 4_000);
});
