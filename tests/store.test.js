import test from 'node:test';
import assert from 'node:assert/strict';

import { createStore } from '../js/store.js';
import { dailySpec } from '../js/daily.js';

/** Minimal localStorage double, index enumeration included. */
function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    dump: () => Object.fromEntries(data),
  };
}

test('round-trips theme, difficulty and cursor', () => {
  const store = createStore(fakeStorage());
  assert.equal(store.getTheme(), null, 'nothing stored yet');
  store.setTheme('dark');
  assert.equal(store.getTheme(), 'dark');

  store.setDifficulty('expert');
  assert.equal(store.getDifficulty(), 'expert');

  assert.equal(store.getPuzzleIndex('hard'), 0, 'unknown mode starts at zero');
  store.setPuzzleIndex('hard', 5);
  store.setPuzzleIndex('easy', 2);
  assert.equal(store.getPuzzleIndex('hard'), 5, 'one tier does not clobber another');
  assert.equal(store.getPuzzleIndex('easy'), 2);
});

test('clearTheme drops the override so the OS preference can win again', () => {
  const storage = fakeStorage({ 'sudoku.v1.theme': 'dark' });
  const store = createStore(storage);
  store.clearTheme();
  assert.equal(store.getTheme(), null, 'absent value means follow the OS');
  assert.equal('sudoku.v1.theme' in storage.dump(), false, 'the key itself is gone');

  // clearTheme must also drop a session-pinned value when the write failed
  const broken = createStore({
    getItem: () => null,
    setItem() { throw new Error('denied'); },
    removeItem() { throw new Error('denied'); },
  });
  broken.setTheme('light');
  broken.clearTheme();
  assert.equal(broken.getTheme(), null, 'the in-memory copy is removed too');
});

test('a storage backend that throws still serves the session', () => {
  const store = createStore({
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
    removeItem() { throw new Error('denied'); },
  });
  store.setTheme('light');
  assert.equal(store.getTheme(), 'light', 'in-memory fallback keeps the value');
  store.saveGame({ key: 'x' });
  assert.deepEqual(store.loadSave('x'), { key: 'x' });
});

test('a backend that only fails writes still serves the fresh value', () => {
  // the realistic quota failure: reads succeed, setItem throws. A stale
  // on-disk value must not shadow what this session wrote.
  const store = createStore({
    getItem: (k) => (k === 'sudoku.v1.save.easy:1' ? JSON.stringify({ key: 'easy:1', grid: 'STALE' }) : null),
    setItem() { throw new Error('QuotaExceededError'); },
    removeItem() {},
  });
  store.setTheme('dark');
  assert.equal(store.getTheme(), 'dark', 'the failed write still serves this session');
  store.saveGame({ key: 'easy:1', grid: 'FRESH' });
  assert.equal(store.loadSave('easy:1').grid, 'FRESH', 'the stale on-disk board is not resumed');
});

test('corrupt values degrade to no data and are dropped', () => {
  const storage = fakeStorage({
    'sudoku.v1.theme': 'neither-light-nor-dark',
    'sudoku.v1.cursor': '{{{not json',
    'sudoku.v1.best': 'null',
    'sudoku.v1.save': 'also not json',
  });
  const store = createStore(storage);
  assert.equal(store.getTheme(), null);
  assert.equal(store.getPuzzleIndex('easy'), 0);
  assert.deepEqual(store.getAllBest(), {});
  assert.equal(store.loadSave('any'), null);
  assert.equal(storage.dump()['sudoku.v1.cursor'], undefined, 'the bad value is cleared');
});

test('a cursor that parses to a primitive still reads and writes safely', () => {
  // valid JSON but not a map: property assignment on a primitive throws in
  // strict mode, and an array loses named props on stringify — every shape
  // must degrade to "no cursor", never crash the New-puzzle path
  for (const raw of ['5', '"three"', 'true', '[]']) {
    const storage = fakeStorage({ 'sudoku.v1.cursor': raw });
    const store = createStore(storage);
    assert.equal(store.getPuzzleIndex('easy'), 0, `${raw} holds no cursor`);
    store.setPuzzleIndex('easy', 3);
    assert.equal(store.getPuzzleIndex('easy'), 3, 'the fresh cursor round-trips');
    store.setPuzzleIndex('hard', 1);
    assert.equal(store.getPuzzleIndex('easy'), 3, 'one tier does not clobber another');
  }
});

test('loadSave only resumes the puzzle it was written for', () => {
  const store = createStore(fakeStorage());
  store.saveGame({ key: 'easy:3', status: 'playing' });
  assert.deepEqual(store.loadSave('easy:3'), { key: 'easy:3', status: 'playing' });
  assert.equal(store.loadSave('easy:4'), null, 'a save for another puzzle is ignored');
  store.clearSave('easy:3');
  assert.equal(store.loadSave('easy:3'), null);
});

test('each puzzle keeps its own save; a tier switch leaves the others alone', () => {
  const store = createStore(fakeStorage());
  store.saveGame({ key: 'easy:3', grid: 'a' });
  store.saveGame({ key: 'medium:1', grid: 'b' });
  assert.equal(store.loadSave('easy:3').grid, 'a');
  assert.equal(store.loadSave('medium:1').grid, 'b', 'saving one puzzle does not clobber another');
  store.clearSave('medium:1');
  assert.equal(store.loadSave('medium:1'), null);
  assert.equal(store.loadSave('easy:3').grid, 'a', 'clearing one save leaves the rest');
});

test('adoptSave takes the other tab write, not this session own autosave', () => {
  // The cross-tab race: both tabs autosave the same slot. The loser must read
  // the winner's board, which loadSave cannot do - the write-through overlay
  // answers with the loser's own last write.
  const storage = fakeStorage();
  const a = createStore(storage);
  const b = createStore(storage);
  b.saveGame({ key: 'easy:0', grid: 'B-BOARD' });
  a.saveGame({ key: 'easy:0', grid: 'A-BOARD' });
  assert.equal(b.loadSave('easy:0').grid, 'B-BOARD', 'loadSave is shadowed by the overlay');
  const winning = storage.dump()['sudoku.v1.save.easy:0'];
  assert.equal(b.adoptSave('easy:0', winning).grid, 'A-BOARD', 'the winning write is adopted');
  assert.equal(b.loadSave('easy:0').grid, 'A-BOARD', 'the adopted save is what this session serves now');
});

test('a cleared slot is dropped by clearSave, not adopted', () => {
  const storage = fakeStorage();
  const store = createStore(storage);
  store.saveGame({ key: 'daily:2026-12-03', grid: 'MINE' });
  assert.equal(store.adoptSave('daily:2026-12-03', null), null, 'a removal adopts nothing');
  store.clearSave('daily:2026-12-03'); // what app.js does on newValue === null
  assert.equal(store.loadSave('daily:2026-12-03'), null, 'the stale local copy is gone');
});

test('adoptSave ignores a save written for another puzzle', () => {
  const store = createStore(fakeStorage());
  assert.equal(store.adoptSave('easy:0', JSON.stringify({ key: 'medium:4' })), null);
  assert.equal(store.adoptSave('easy:0', '{{{not json'), null, 'a corrupt event value degrades to nothing');
});

test('a record with a real time but corrupt counts keeps the time and zeroes the counts', () => {
  // the companion fields were unsanitized while timeMs was guarded: a
  // half-written record rendered as `undefined` / `undefined/3` in the table
  const storage = fakeStorage({
    'sudoku.v1.best': JSON.stringify({ easy: { timeMs: 60_000, mistakes: 'lots', hints: null } }),
  });
  const store = createStore(storage);
  assert.deepEqual(store.getBest('easy'), { timeMs: 60_000, mistakes: 0, hints: 0 },
    'the real time survives, the junk counts become zero');

  store.recordBest('easy', { timeMs: 30_000, mistakes: undefined, hints: 2 });
  assert.deepEqual(store.getBest('easy'), { timeMs: 30_000, mistakes: 0, hints: 2 },
    'a new record never stores a junk companion');
  assert.deepEqual(
    JSON.parse(storage.getItem('sudoku.v1.best')).easy,
    { timeMs: 30_000, mistakes: 0, hints: 2 },
    'the sanitized record is what lands on disk',
  );
});

test('the old single-slot save is picked up once and migrated', () => {
  const storage = fakeStorage({ 'sudoku.v1.save': JSON.stringify({ key: 'easy:2', grid: 'legacy' }) });
  const store = createStore(storage);
  assert.deepEqual(store.loadSave('easy:2'), { key: 'easy:2', grid: 'legacy' });
  assert.equal(storage.dump()['sudoku.v1.save'], undefined, 'the legacy slot is dropped');
  store.saveGame({ key: 'easy:2', grid: 'fresh' });
  assert.equal(store.loadSave('easy:2').grid, 'fresh', 'later writes use the per-puzzle slot');
});

test('old daily save slots are pruned, everything else survives', () => {
  const storage = fakeStorage({
    'sudoku.v1.save.daily:2026-11-01': JSON.stringify({ key: 'daily:2026-11-01' }),
    'sudoku.v1.save.daily:2026-11-29': JSON.stringify({ key: 'daily:2026-11-29' }),
    'sudoku.v1.save.daily:2026-12-02': JSON.stringify({ key: 'daily:2026-12-02' }),
    'sudoku.v1.save.daily:not-a-date': 'junk',
    'sudoku.v1.save.hard:4': JSON.stringify({ key: 'hard:4' }),
  });
  const store = createStore(storage);
  store.pruneOldDailySaves(7, new Date(2026, 11, 2));
  const left = Object.keys(storage.dump());
  assert.ok(!left.includes('sudoku.v1.save.daily:2026-11-01'), 'a month-old daily is dropped');
  assert.ok(left.includes('sudoku.v1.save.daily:2026-11-29'), 'a daily inside the window stays');
  assert.ok(left.includes('sudoku.v1.save.daily:2026-12-02'), "today's daily stays");
  assert.ok(left.includes('sudoku.v1.save.daily:not-a-date'), 'unparsable keys are left alone');
  assert.ok(left.includes('sudoku.v1.save.hard:4'), 'tier saves are not dailies');
});

test('recordBest keeps the fastest time and reports the record', () => {
  const store = createStore(fakeStorage());
  assert.equal(store.getBest('easy'), null);

  let r = store.recordBest('easy', { timeMs: 60_000, mistakes: 2, hints: 1 });
  assert.equal(r.isRecord, true);
  r = store.recordBest('easy', { timeMs: 45_000, mistakes: 5, hints: 3 });
  assert.equal(r.isRecord, true, 'a faster time wins regardless of mistakes');
  assert.deepEqual(r.best, { timeMs: 45_000, mistakes: 5, hints: 3 });

  r = store.recordBest('easy', { timeMs: 50_000, mistakes: 0, hints: 0 });
  assert.equal(r.isRecord, false);
  assert.equal(r.best.timeMs, 45_000, 'a slower time leaves the record alone');

  store.recordBest('medium', { timeMs: 10_000, mistakes: 0, hints: 0 });
  assert.deepEqual(Object.keys(store.getAllBest()).sort(), ['easy', 'medium']);

  for (const junk of [-1000, Number.NaN, undefined]) {
    const r = store.recordBest('easy', { timeMs: junk, mistakes: 0, hints: 0 });
    assert.equal(r.isRecord, false, `${String(junk)} is not a time`);
    assert.equal(r.best.timeMs, 45_000, 'the real record survives junk input');
  }
  assert.equal(store.recordBest('daily', { timeMs: -1, mistakes: 0, hints: 0 }).best, null);
  assert.equal(store.getBest('daily'), null, 'no negative phantom record was stored');
});

test('a corrupt best-times blob heals itself instead of blocking the board', () => {
  const storage = fakeStorage({
    'sudoku.v1.best': JSON.stringify({
      easy: { timeMs: 'forty-five seconds', mistakes: 0, hints: 0 },
      medium: null,
      hard: { timeMs: -60_000, mistakes: 9, hints: 0 },
      expert: { timeMs: Number.NaN, mistakes: 0, hints: 0 },
      daily: { timeMs: 90_000, mistakes: 1, hints: 2 },
    }),
  });
  const store = createStore(storage);

  // one bad row used to poison the whole board: it rendered as `NaN:NaN` and
  // every later solve had to beat a time no clock can produce
  assert.deepEqual(Object.keys(store.getAllBest()), ['daily'], 'only the real record survives');
  assert.equal(store.getBest('easy'), null);
  assert.equal(store.getBest('expert'), null);

  const all = store.getAllBest();
  all.daily.timeMs = 1;
  delete all.daily;
  assert.equal(store.getBest('daily').timeMs, 90_000, 'the board owns a copy, not the cache');

  const r = store.recordBest('easy', { timeMs: 45_000, mistakes: 0, hints: 0 });
  assert.equal(r.isRecord, true, 'a corrupt entry must not stand as the time to beat');
  assert.deepEqual(
    Object.keys(JSON.parse(storage.getItem('sudoku.v1.best'))).sort(),
    ['daily', 'easy'],
    'the next write stores the sanitized map, so the junk is gone for good',
  );
});

test('pruneOldDailySaves copes with un-enumerable storage and memory-only slots', () => {
  const disk = new Map([['sudoku.v1.save.daily:2019-03-03', JSON.stringify({ key: 'daily:2019-03-03' })]]);
  const source = {
    getItem: (k) => (disk.has(k) ? disk.get(k) : null),
    setItem: (k, v) => {
      if (k.endsWith('2020-01-02')) throw new Error('quota'); // memory-only slot
      disk.set(k, v);
    },
    removeItem: (k) => disk.delete(k),
    // enumeration is not part of the Storage contract: Safari and sandboxed
    // frames can refuse it, and boot must not die over a housekeeping sweep
    get length() {
      throw new Error('blocked');
    },
    key: () => null,
  };
  const store = createStore(source);
  store.saveGame({ key: 'daily:2020-01-02', grid: 'x' }); // stale, and never reached disk
  store.saveGame({ key: 'daily:2026-12-02', grid: 'y' }); // today

  store.pruneOldDailySaves(7, new Date(2026, 11, 2));

  assert.equal(store.loadSave('daily:2020-01-02'), null, 'the memory-only stale slot is swept');
  assert.equal(store.loadSave('daily:2026-12-02').grid, 'y', "today's daily survives");
  assert.ok(disk.has('sudoku.v1.save.daily:2019-03-03'), 'an un-enumerable key is left alone, not fatal');
  assert.equal(disk.has('sudoku.v1.save.daily:2020-01-02'), false, 'the failed write left nothing on disk');
});

test('the daily spec is stable per date and varies across dates', () => {
  const today = dailySpec(new Date(2026, 11, 2));
  assert.equal(today.key, 'daily:2026-12-02');
  assert.deepEqual(
    [today.puzzle, today.solution, today.difficulty],
    [dailySpec(new Date(2026, 11, 2, 23, 59)).puzzle, today.solution, today.difficulty],
    'the same local date always yields the same puzzle and tier',
  );
  assert.match(today.label, /\d/, 'the label is a locale-formatted date');
  assert.notEqual(today.label, dailySpec(new Date(2026, 11, 3)).label);
  assert.ok(today.puzzle.includes('.'), 'the daily is a puzzle, not a solution');
  assert.notEqual(dailySpec(new Date(2026, 11, 3)).puzzle, today.puzzle);
  assert.notEqual(dailySpec(new Date(2027, 0, 1)).key, today.key);
});
