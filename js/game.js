// Game state machine: rules, notes, undo/redo, hints, mistakes, clock. No DOM,
// no storage — js/app.js owns rendering and persistence, tests drive this directly.

import {
  ALL_DIGITS,
  CELLS,
  EMPTY,
  findConflicts,
  formatGrid,
  givenMask,
  isSolved,
  parsePuzzle,
  pruneNotes,
} from './engine.js';

export const HINT_LIMIT = 3;
const HISTORY_LIMIT = 200;

export class Game {
  /**
   * @param {object} spec
   * @param {string} spec.puzzle 81-char puzzle string
   * @param {string} spec.solution 81-char solution string (shipped alongside)
   * @param {string} [spec.key] identity used for saves and best times
   * @param {string} [spec.difficulty]
   * @param {string} [spec.label]
   * @param {() => number} [spec.now] clock injectable for tests
   */
  constructor({ puzzle, solution, key = '', difficulty = '', label = '', now = () => Date.now() }) {
    this.puzzle = parsePuzzle(puzzle);
    this.solution = parsePuzzle(solution);
    this.given = givenMask(this.puzzle);
    this.key = key;
    this.difficulty = difficulty;
    this.label = label;
    this.now = now;

    this.grid = Uint8Array.from(this.puzzle);
    this.notes = new Uint16Array(CELLS);
    this.selected = -1;
    this.notesMode = false;
    // number lock: with notes mode on, board input stamps this digit's note
    this.numberLock = false;
    this.lockedDigit = 0; // 0 = armed with no digit yet; lockActive() covers that
    this.mistakes = 0;
    this.hints = 0;
    this.status = 'playing'; // 'playing' | 'paused' | 'won'

    this.undoStack = [];
    this.redoStack = [];

    // clock: accumulated ms + the instant the current run started (-1 = stopped;
    // a sentinel of 0 would collide with a clock whose epoch is t = 0)
    this.accumulated = 0;
    this.runFrom = -1;
  }

  // -- clock ---------------------------------------------------------------

  // wall clocks step (NTP, DST, manual edits): a backwards jump must never
  // surface as negative elapsed time, which a best-times board could never beat
  elapsedMs() {
    return Math.max(0, this.accumulated + (this.runFrom >= 0 ? this.now() - this.runFrom : 0));
  }

  /** Bank the current run, ignoring backwards clock steps. */
  bankRun() {
    if (this.runFrom >= 0) {
      this.accumulated += Math.max(0, this.now() - this.runFrom);
      this.runFrom = -1;
    }
  }

  /** Starts (or resumes) the clock. A won game never runs again. */
  start() {
    if (this.status === 'won' || this.runFrom >= 0) return;
    this.status = 'playing';
    this.runFrom = this.now();
  }

  /** Stops the clock and freezes the board; `start`/player input resumes it. */
  pause() {
    if (this.status === 'won') return;
    this.bankRun();
    this.status = 'paused';
  }

  togglePause() {
    if (this.status === 'won') return;
    // never start a clock the player never ran: pausing an unstarted game just
    // hides the board, it does not begin a timed run behind the veil
    if (this.status === 'paused') this.start();
    else this.pause();
  }

  // -- queries -------------------------------------------------------------

  isGiven(index) {
    return this.given[index] === 1;
  }

  valueAt(index) {
    return this.grid[index];
  }

  notesAt(index) {
    return this.notes[index];
  }

  /** Cells whose digit contradicts the shipped solution. */
  wrongCells() {
    const flags = new Uint8Array(CELLS);
    for (let i = 0; i < CELLS; i++) flags[i] = this.grid[i] !== EMPTY && this.grid[i] !== this.solution[i] ? 1 : 0;
    return flags;
  }

  /** Cells breaking row/col/box uniqueness, independent of the solution. */
  conflicts() {
    return findConflicts(this.grid);
  }

  /** Digits already placed `count` times: the pad dims them at 9. */
  digitCounts() {
    const counts = new Int8Array(10);
    for (let i = 0; i < CELLS; i++) counts[this.grid[i]]++;
    return counts;
  }

  remainingFor(digit) {
    let n = 0;
    for (let i = 0; i < CELLS; i++) if (this.grid[i] === digit) n++;
    return 9 - n;
  }

  isComplete() {
    return isSolved(this.grid);
  }

  /** True when every cell matches the solution — the real win test. */
  matchesSolution() {
    for (let i = 0; i < CELLS; i++) if (this.grid[i] !== this.solution[i]) return false;
    return true;
  }

  // -- history -------------------------------------------------------------

  snapshot() {
    return {
      grid: Uint8Array.from(this.grid),
      notes: Uint16Array.from(this.notes),
    };
  }

  restore(snap) {
    this.grid.set(snap.grid);
    this.notes.set(snap.notes);
  }

  pushHistory() {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    if (!this.canUndo() || this.status !== 'playing') return false;
    this.redoStack.push(this.snapshot());
    this.restore(this.undoStack.pop());
    return true;
  }

  redo() {
    if (!this.canRedo() || this.status !== 'playing') return false;
    this.undoStack.push(this.snapshot());
    this.restore(this.redoStack.pop());
    return true;
  }

  // -- mutation ------------------------------------------------------------

  select(index) {
    if (this.status !== 'playing') return;
    if (index < 0 || index >= CELLS) return;
    this.selected = index;
  }

  /**
   * Drops the selection. `select` rejects index < 0, so removing a note has no
   * other way to let go of the square whose last mark just disappeared.
   */
  clearSelection() {
    if (this.status !== 'playing') return;
    this.selected = -1;
  }

  /**
   * True when board input answers to the locked digit instead of the digit
   * pressed: notes mode decides whether that means a pencil mark or a fill.
   */
  lockActive() {
    return this.numberLock && this.lockedDigit >= 1 && this.lockedDigit <= 9;
  }

  /**
   * The pad's lock tool. Independent of notes mode: it can stamp or fill.
   * Releasing it drops the selection, so the digit press that follows cannot
   * land on a cell chosen while the lock was painting the board.
   */
  toggleNumberLock() {
    if (this.status !== 'playing') return this.numberLock;
    this.numberLock = !this.numberLock;
    if (!this.numberLock) this.selected = -1;
    return this.numberLock;
  }

  /**
   * Picks the digit the board works with. While the lock is live a pad digit
   * means "this one", never "fill the cell", so filling moves out of `input`.
   */
  chooseLockedDigit(digit) {
    if (this.status !== 'playing') return false;
    if (!Number.isInteger(digit) || digit < 1 || digit > 9) return false;
    this.lockedDigit = digit;
    return true;
  }

  /**
   * The one entry point for player input. In notes mode `digit` toggles a pencil
   * mark and is never a mistake; otherwise it fills the cell. With the number
   * lock live `digit` is ignored — the locked digit is what gets toggled.
   * Returns whether the board changed, plus `mistake` so the UI can flash the
   * cell, plus `noteRemoved` (only when a pencil mark was lifted) so the UI can
   * release a selection that no longer has a reason to exist.
   */
  input(cell, digit) {
    if (this.status !== 'playing') return { changed: false };
    if (cell < 0 || this.isGiven(cell)) return { changed: false };
    if (this.lockActive()) digit = this.lockedDigit;
    if (digit < 1 || digit > 9) return { changed: false };
    this.start();

    if (this.notesMode) {
      if (this.grid[cell] !== EMPTY) return { changed: false };
      this.pushHistory();
      const wasSet = (this.notes[cell] & (1 << digit)) !== 0; // read before the xor decides it
      this.notes[cell] ^= 1 << digit;
      return { changed: true, ...(wasSet ? { noteRemoved: true } : {}) };
    }

    if (this.grid[cell] === digit) return { changed: false };
    this.pushHistory();
    this.grid[cell] = digit;
    pruneNotes(this.notes, cell, digit);
    const mistake = this.grid[cell] !== this.solution[cell];
    if (mistake) this.mistakes++;
    this.checkWin();
    return { changed: true, mistake };
  }

  /**
   * Clears the cell. With a value present it removes the value only; on an empty
   * cell it wipes that cell's notes, matching how players reach for backspace.
   * `noteRemoved` accompanies only the note wipe, so the UI can tell a square
   * that just lost its last reason to stay selected from one that merely shed
   * a digit.
   */
  erase(cell) {
    if (this.status !== 'playing') return { changed: false };
    if (cell < 0 || this.isGiven(cell)) return { changed: false };
    this.start();
    if (this.grid[cell] !== EMPTY) {
      this.pushHistory();
      this.grid[cell] = EMPTY;
      return { changed: true };
    }
    if (this.notes[cell] === 0) return { changed: false };
    this.pushHistory();
    this.notes[cell] = 0;
    return { changed: true, noteRemoved: true };
  }

  /** Removes every instance of `digit` from the board — the pad's long-press. */
  clearDigit(digit) {
    if (this.status !== 'playing') return { changed: false };
    // like input: only real digits. Without this, digit 0 silently matched
    // every empty cell and pushed a do-nothing undo snapshot per call
    if (!Number.isInteger(digit) || digit < 1 || digit > 9) return { changed: false };
    this.start();
    let changed = false;
    for (let i = 0; i < CELLS; i++) {
      if (this.grid[i] === digit && !this.isGiven(i)) {
        if (!changed) this.pushHistory();
        changed = true;
        this.grid[i] = EMPTY;
      }
    }
    return { changed };
  }

  /** Notes mode and the number lock are independent: neither releases the other. */
  toggleNotesMode() {
    if (this.status !== 'playing') return this.notesMode;
    this.notesMode = !this.notesMode;
    return this.notesMode;
  }

  /**
   * Reveals the correct digit. Prefers the selected cell; otherwise the first
   * empty-or-wrong cell, walking the board so repeated hints stay useful. A hint
   * also lifts the cell's notes and never counts as a mistake.
   */
  hint() {
    if (this.status !== 'playing') return { changed: false, remaining: HINT_LIMIT - this.hints };
    if (this.hints >= HINT_LIMIT) return { changed: false, remaining: 0 };
    const targets = [];
    if (this.selected >= 0 && !this.isGiven(this.selected) && this.grid[this.selected] !== this.solution[this.selected]) {
      targets.push(this.selected);
    } else {
      for (let i = 0; i < CELLS; i++) {
        if (!this.isGiven(i) && this.grid[i] !== this.solution[i]) targets.push(i);
      }
    }
    if (targets.length === 0) return { changed: false, remaining: HINT_LIMIT - this.hints };
    this.start();
    this.pushHistory();
    const cell = targets[0];
    this.grid[cell] = this.solution[cell];
    pruneNotes(this.notes, cell, this.solution[cell]);
    this.hints++;
    this.selected = cell;
    this.checkWin();
    return { changed: true, cell, remaining: HINT_LIMIT - this.hints };
  }

  checkWin() {
    if (this.status === 'won') return false;
    if (!this.isComplete() || !this.matchesSolution()) return false;
    this.bankRun();
    this.status = 'won';
    return true;
  }

  // -- persistence ---------------------------------------------------------

  toJSON() {
    return {
      v: 1,
      key: this.key,
      difficulty: this.difficulty,
      label: this.label,
      grid: formatGrid(this.grid),
      notes: Array.from(this.notes),
      mistakes: this.mistakes,
      hints: this.hints,
      accumulated: this.elapsedMs(),
      status: this.status,
      selected: this.selected,
      notesMode: this.notesMode,
      numberLock: this.numberLock,
      lockedDigit: this.lockedDigit,
    };
  }

  /** Rebuilds a saved game. `now` must be injected so the clock stays frozen. */
  static fromJSON(data, { puzzle, solution, now = () => Date.now() }) {
    if (!data || data.v !== 1) return null;
    // key/difficulty/label are display + identity data: a hand-edited or
    // half-written save must not smuggle non-strings into the status bar
    const str = (value) => (typeof value === 'string' ? value : '');
    const game = new Game({
      puzzle,
      solution,
      key: str(data.key),
      difficulty: str(data.difficulty),
      label: str(data.label),
      now,
    });
    if (typeof data.grid === 'string' && data.grid.replace(/[^0-9.]/g, '').length === CELLS) {
      game.grid = parsePuzzle(data.grid);
    }
    if (Array.isArray(data.notes) && data.notes.length === CELLS) {
      // ALL_DIGITS, not 0x3ff: bit 0 is no candidate, it must not survive a round-trip
      game.notes = Uint16Array.from(data.notes, (n) => (Number.isInteger(n) ? n & ALL_DIGITS : 0));
    }
    game.mistakes = nonNegative(data.mistakes);
    game.hints = Math.min(HINT_LIMIT, nonNegative(data.hints));
    game.accumulated = nonNegative(data.accumulated);
    game.selected = Number.isInteger(data.selected) && data.selected >= 0 && data.selected < CELLS ? data.selected : -1;
    game.notesMode = Boolean(data.notesMode);
    // the lock needs a digit in 1-9 to do anything; 0 means armed but unchosen
    game.numberLock = Boolean(data.numberLock);
    game.lockedDigit = Number.isInteger(data.lockedDigit) && data.lockedDigit >= 1 && data.lockedDigit <= 9 ? data.lockedDigit : 0;
    // A save must belong to the puzzle it resumes against: if the grid
    // contradicts the current clues (regenerated bank, hand-edited storage)
    // start fresh rather than show a board mixing two puzzles.
    for (let i = 0; i < CELLS; i++) {
      if (game.given[i] && game.grid[i] !== game.puzzle[i]) return null;
    }
    // saves resume paused: the player decides when the clock runs again.
    // A save cannot assert its own win - re-derive it from the board, or a
    // hand-edited status: 'won' would post a bogus time to the best board
    game.status = 'paused';
    game.runFrom = -1;
    game.checkWin();
    return game;
  }
}

function nonNegative(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}
