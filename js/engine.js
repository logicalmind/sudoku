// Pure Sudoku rules engine. No DOM, no Node APIs — imported by both the page and the tests.

export const SIZE = 9;
export const BOX = 3;
export const CELLS = SIZE * SIZE;

export const EMPTY = 0;

/** Row / column / box unit index lists, 27 units total. */
export const UNITS = (() => {
  const units = [];
  for (let r = 0; r < SIZE; r++) units.push(rowIndices(r));
  for (let c = 0; c < SIZE; c++) units.push(colIndices(c));
  for (let br = 0; br < SIZE; br += BOX) {
    for (let bc = 0; bc < SIZE; bc += BOX) {
      const cells = [];
      for (let r = br; r < br + BOX; r++) {
        for (let c = bc; c < bc + BOX; c++) cells.push(r * SIZE + c);
      }
      units.push(cells);
    }
  }
  return units;
})();

/** Peer list per cell: every cell sharing a row, column or box (81 entries, 20 each, no self). */
export const PEERS = (() => {
  const sets = Array.from({ length: CELLS }, () => new Set());
  for (const unit of UNITS) {
    for (const a of unit) {
      for (const b of unit) {
        if (a !== b) sets[a].add(b);
      }
    }
  }
  return sets.map((set) => Uint8Array.from(set));
})();

function rowIndices(r) {
  const cells = [];
  for (let c = 0; c < SIZE; c++) cells.push(r * SIZE + c);
  return cells;
}

function colIndices(c) {
  const cells = [];
  for (let r = 0; r < SIZE; r++) cells.push(r * SIZE + c);
  return cells;
}

export function rowOf(index) {
  return (index / SIZE) | 0;
}

export function colOf(index) {
  return index % SIZE;
}

export function boxOf(index) {
  return ((rowOf(index) / BOX) | 0) * BOX + ((colOf(index) / BOX) | 0);
}

export function cellIndex(row, col) {
  return row * SIZE + col;
}

/** '53..7....' style 81-char string (0 or . for empty) -> Uint8Array of digits. */
export function parsePuzzle(text) {
  const compact = String(text).replace(/[^0-9.]/g, '');
  if (compact.length !== CELLS) {
    throw new RangeError(`puzzle must have ${CELLS} cells, got ${compact.length}`);
  }
  const grid = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) {
    const ch = compact[i];
    grid[i] = ch === '.' ? EMPTY : ch.charCodeAt(0) - 48;
  }
  return grid;
}

export function formatGrid(grid) {
  let out = '';
  for (let i = 0; i < CELLS; i++) out += grid[i] === EMPTY ? '.' : String(grid[i]);
  return out;
}

/** Cells of `grid` that are prefilled — the untouchable clues. */
export function givenMask(grid) {
  const mask = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) mask[i] = grid[i] === EMPTY ? 0 : 1;
  return mask;
}

/** Digits that may legally go in `index` right now, as a bitmask (bit d = digit d). */
export function candidatesFor(grid, index) {
  if (grid[index] !== EMPTY) return 0;
  let mask = 0;
  for (const peer of PEERS[index]) {
    const v = grid[peer];
    if (v !== EMPTY) mask |= 1 << v;
  }
  return ALL_DIGITS & ~mask;
}

export const ALL_DIGITS = 0b1111111110;

/**
 * Marks every cell that participates in a duplicate, within each row, column
 * and box. Use `conflictCount` for a total. (Win detection composes this with
 * `isFull` — a full grid alone is never a win.)
 */
export function findConflicts(grid) {
  const flags = new Uint8Array(CELLS);
  for (const unit of UNITS) {
    const first = new Int16Array(10).fill(-1);
    for (const cell of unit) {
      const v = grid[cell];
      if (v === EMPTY) continue;
      if (first[v] === -1) {
        first[v] = cell;
      } else {
        flags[cell] = 1;
        flags[first[v]] = 1;
      }
    }
  }
  return flags;
}

export function conflictCount(grid) {
  const flags = findConflicts(grid);
  let n = 0;
  for (let i = 0; i < CELLS; i++) n += flags[i];
  return n;
}

export function isFull(grid) {
  for (let i = 0; i < CELLS; i++) if (grid[i] === EMPTY) return false;
  return true;
}

/** Full and conflict-free — the win condition. */
export function isSolved(grid) {
  return isFull(grid) && conflictCount(grid) === 0;
}

/** True when `value` collides with a peer of `index` in `grid`. */
export function violatesPeers(grid, index, value) {
  for (const peer of PEERS[index]) {
    if (grid[peer] === value) return true;
  }
  return false;
}

/**
 * Clears notes made impossible by placing `value` at `index` (in place).
 * Notes of a solved cell are dropped too. Keeps the board tidy the way
 * players expect after a fill.
 */
export function pruneNotes(notes, index, value) {
  notes[index] = 0;
  const bit = 1 << value;
  for (const peer of PEERS[index]) {
    notes[peer] &= ~bit;
  }
}

export function bitCount(mask) {
  let n = 0;
  while (mask) {
    mask &= mask - 1;
    n++;
  }
  return n;
}

export function digitsOf(mask) {
  const out = [];
  for (let d = 1; d <= 9; d++) if (mask & (1 << d)) out.push(d);
  return out;
}

/** ms -> 'm:ss', or 'h:mm:ss' past an hour. Paused boards show the frozen elapsed time. */
export function formatTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}
