// Browser layer: builds the board, wires input, persists state. All rules live in
// engine.js / game.js; this file only translates between DOM and Game.

import { CELLS, EMPTY, formatTime, rowOf, colOf, cellIndex, SIZE } from './engine.js';
import { Game, HINT_LIMIT } from './game.js';
import { PUZZLES, DIFFICULTIES } from './puzzles.js';
import { dailySpec } from './daily.js';
import { createStore } from './store.js';

/**
 * The storage object, or null when it cannot even be read. `localStorage` can
 * throw on the property access itself (Safari with cookies blocked, sandboxed
 * iframes), and store.js handles a missing backend as "memory only".
 */
function safeStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const store = createStore(safeStorage());

const el = {
  board: document.getElementById('board'),
  pad: document.getElementById('pad'),
  clock: document.getElementById('clock'),
  pauseBtn: document.getElementById('pauseBtn'),
  themeBtn: document.getElementById('themeBtn'),
  difficultyBar: document.getElementById('difficultyBar'),
  statusLabel: document.getElementById('statusLabel'),
  mistakes: document.getElementById('mistakes'),
  hints: document.getElementById('hints'),
  bestTime: document.getElementById('bestTime'),
  bestRows: document.getElementById('bestRows'),
  undoBtn: document.getElementById('undoBtn'),
  redoBtn: document.getElementById('redoBtn'),
  eraseBtn: document.getElementById('eraseBtn'),
  notesBtn: document.getElementById('notesBtn'),
  lockBtn: document.getElementById('lockBtn'),
  hintBtn: document.getElementById('hintBtn'),
  newBtn: document.getElementById('newBtn'),
  veil: document.getElementById('veil'),
  veilTitle: document.getElementById('veilTitle'),
  veilBtn: document.getElementById('veilBtn'),
  controls: document.getElementById('controls'),
  live: document.getElementById('live'),
  winModal: document.getElementById('winModal'),
  winKicker: document.getElementById('winKicker'),
  winTitle: document.getElementById('winTitle'),
  winTime: document.getElementById('winTime'),
  winMistakes: document.getElementById('winMistakes'),
  winHints: document.getElementById('winHints'),
  winBest: document.getElementById('winBest'),
  winNote: document.getElementById('winNote'),
  winNew: document.getElementById('winNew'),
  winClose: document.getElementById('winClose'),
  helpModal: document.getElementById('helpModal'),
  helpClose: document.getElementById('helpClose'),
};

const KNOWN_MODES = [...DIFFICULTIES, 'daily'];
const storedMode = store.getDifficulty();
const startMode = KNOWN_MODES.includes(storedMode) ? storedMode : 'easy';

let game = null;
let currentSpec = null; // the spec the on-screen game was built from
let cells = []; // { button, digitEl, notesEl }
let currentMode = startMode; // 'easy' | ... | 'daily'
let lastNonDaily = startMode === 'daily' ? 'easy' : startMode;

// the last digit the player asked the pad or keyboard to place, with the cell it
// went into: matching digits stay lit while that cell is still the selection,
// which covers the stamps that leave the cell empty (pencil notes)
let padDigit = EMPTY;
let padDigitCell = -1;
const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------------------
// theme
// ---------------------------------------------------------------------------

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function paintTheme(theme) {
  document.documentElement.dataset.theme = theme;
  // the static meta never syncs itself: name the scheme actually painted so
  // UA widgets (scrollbars, form controls) follow the active theme
  document.querySelector('meta[name="color-scheme"]').content = theme;
}

// an absent key means "follow the OS", so boot paints without storing —
// pinning on every visit would defeat the OS preference for good
paintTheme(store.getTheme() ?? (darkQuery.matches ? 'dark' : 'light'));

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  // pinning the OS's own answer is a constraint, not a preference: clear the
  // key so a later OS flip is still honoured
  if (next === (darkQuery.matches ? 'dark' : 'light')) store.clearTheme();
  else store.setTheme(next);
  paintTheme(next);
}

el.themeBtn.addEventListener('click', toggleTheme);

// the OS can flip mid-session; only an explicit override outranks it
darkQuery.addEventListener('change', () => {
  if (!store.getTheme()) paintTheme(darkQuery.matches ? 'dark' : 'light');
});

// ---------------------------------------------------------------------------
// board construction
// ---------------------------------------------------------------------------

function buildBoard() {
  el.board.replaceChildren();
  cells = [];
  for (let i = 0; i < CELLS; i++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cell';
    button.dataset.index = String(i);
    button.tabIndex = i === 0 ? 0 : -1;

    const digit = document.createElement('span');
    digit.className = 'digit';

    const notes = document.createElement('span');
    notes.className = 'notes';
    for (let d = 1; d <= 9; d++) {
      const mark = document.createElement('span');
      mark.dataset.digit = String(d);
      notes.appendChild(mark);
    }

    button.append(digit, notes);
    el.board.appendChild(button);
    cells.push({ button, digitEl: digit, notesEl: notes });
  }
}

// ---------------------------------------------------------------------------
// announcements
// ---------------------------------------------------------------------------

// One polite region (the clock repaints silently): mistakes, hint budget, the
// lock and a new record are otherwise colour and label changes only. Announce
// on transitions, never per keystroke, or the region becomes a firehose.
const announced = { game: null, mistakes: 0, hints: 0, lock: false };

function announce(message) {
  // clear first so a repeated identical message still re-fires
  live.textContent = '';
  requestAnimationFrame(() => {
    live.textContent = message;
  });
}

function announceTransitions() {
  // a restored, adopted or freshly built game seeds the snapshot silently
  if (announced.game !== game) {
    announced.game = game;
    announced.mistakes = game.mistakes;
    announced.hints = game.hints;
    announced.lock = game.numberLock;
    return;
  }
  const parts = [];
  if (game.mistakes > announced.mistakes) parts.push(`Incorrect, ${game.mistakes} mistakes`);
  if (game.hints > announced.hints) parts.push(`Hint used, ${HINT_LIMIT - game.hints} left`);
  if (game.numberLock !== announced.lock) parts.push(game.numberLock ? 'Number lock on' : 'Number lock off');
  announced.mistakes = game.mistakes;
  announced.hints = game.hints;
  announced.lock = game.numberLock;
  if (parts.length > 0) announce(parts.join(', '));
}

// ---------------------------------------------------------------------------
// rendering
// ---------------------------------------------------------------------------

function render() {
  const selected = game.selected;
  const selValue = selected >= 0 ? game.valueAt(selected) : EMPTY;
  // the digit in hand: an armed lock owns it, since a locked pad tap paints
  // other cells and leaves the selection on its own value; otherwise it is the
  // selected cell's value, or the digit last placed in that very cell
  const litDigit = game.lockActive()
    ? game.lockedDigit
    : selValue !== EMPTY ? selValue : padDigitCell === selected ? padDigit : EMPTY;
  const wrong = game.wrongCells();
  const conflicts = game.conflicts();
  const roving = selected >= 0 ? selected : 0;

  for (let i = 0; i < CELLS; i++) {
    const { button, digitEl, notesEl } = cells[i];
    const value = game.valueAt(i);
    const given = game.isGiven(i);
    const isSel = i === selected;
    // a noted digit is a live claim on that cell, so it lights the same way a
    // placed one does: filled with the lit digit, or empty with that digit in
    // its pencil notes (bitmask: bit d set = digit d noted)
    const sameDigit = litDigit !== EMPTY && !isSel &&
      (value === litDigit || (value === EMPTY && (game.notesAt(i) & (1 << litDigit)) !== 0));
    const bad = wrong[i] === 1 || conflicts[i] === 1;

    button.classList.toggle('is-given', given);
    button.classList.toggle('is-selected', isSel);
    button.classList.toggle('is-same-digit', sameDigit);
    button.classList.toggle('is-wrong', bad);

    digitEl.textContent = value === EMPTY ? '' : String(value);
    // the cell's hue follows its digit (see the --dN rules in styles.css)
    if (value === EMPTY) delete button.dataset.value;
    else button.dataset.value = String(value);
    const mask = game.notesAt(i);
    for (const mark of notesEl.children) {
      const d = Number(mark.dataset.digit);
      mark.textContent = mask & (1 << d) ? String(d) : '';
    }
    notesEl.hidden = value !== EMPTY;

    const parts = [`row ${rowOf(i) + 1}`, `column ${colOf(i) + 1}`];
    button.setAttribute('aria-label', `${parts.join(', ')}, ${describeCell(i, given, value)}`);
    if (bad) button.setAttribute('aria-invalid', 'true');
    else button.removeAttribute('aria-invalid');
    button.tabIndex = i === roving ? 0 : -1;
  }

  // each pad key doubles as a tally: the badge is how many squares that digit
  // still needs, so "what is nearly finished" is answerable without scanning
  const counts = game.digitCounts();
  for (const button of el.pad.children) {
    const d = Number(button.dataset.digit);
    const remaining = Math.max(0, 9 - counts[d]);
    button.disabled = remaining <= 0;
    button.dataset.remaining = String(remaining);
    button.setAttribute('aria-label', `${d}, ${remaining} left. Shift to clear all`);
    button.title = `Fill ${d} · ${remaining} square${remaining === 1 ? '' : 's'} left · Shift+click clears every ${d} you placed`;
  }

  // while the lock is on the pad is a picker, not a filler: the armed digit
  // carries the pressed state so the choice is legible at a glance
  const locked = game.numberLock ? game.lockedDigit : 0;
  for (const button of el.pad.children) {
    const d = Number(button.dataset.digit);
    button.classList.toggle('is-locked', d === locked);
    button.setAttribute('aria-pressed', String(d === locked));
    // a locked pad picks whatever it shows, chosen or not
    if (game.numberLock) button.title = game.notesMode ? `Stamp ${d}'s note on tapped cells` : `Fill ${d} on tapped cells`;
  }

  el.clock.textContent = formatTime(game.elapsedMs());
  el.mistakes.textContent = String(game.mistakes);
  el.hints.textContent = `${game.hints}`;
  el.statusLabel.textContent = statusLabel();
  el.undoBtn.disabled = !game.canUndo() || game.status === 'won';
  el.redoBtn.disabled = !game.canRedo() || game.status === 'won';
  el.notesBtn.setAttribute('aria-pressed', String(game.notesMode));
  el.lockBtn.setAttribute('aria-pressed', String(game.numberLock));
  el.lockBtn.title = game.numberLock
    ? game.notesMode
      ? 'Number lock on — digits pick a note, tap cells to stamp it (shift+n)'
      : 'Number lock on — digits pick a number, tap cells to fill it (shift+n)'
    : 'Number lock (shift+n)';
  el.hintBtn.disabled = game.hints >= HINT_LIMIT || game.status === 'won';
  el.newBtn.disabled = currentMode === 'daily';
  el.newBtn.title = currentMode === 'daily' ? "Today's puzzle is fixed — pick a difficulty for a new one" : 'New puzzle (x)';
  document.body.classList.toggle('notes-on', game.notesMode);
  document.body.classList.toggle('lock-on', game.lockActive());
  document.body.classList.toggle('is-paused', game.status === 'paused');
  document.body.classList.toggle('is-won', game.status === 'won');
  document.body.classList.toggle('has-mistakes', game.mistakes > 0);

  const best = store.getBest(currentMode);
  el.bestTime.textContent = best ? formatTime(best.timeMs) : '—';
  announceTransitions();
  renderDifficultyBar();
  renderVeil();
  renderBestBoard();
}

function describeCell(index, given, value) {
  if (given) return `clue ${value}`;
  if (value !== EMPTY) return value === game.solution[index] ? String(value) : `incorrect ${value}`;
  const marks = game.notesAt(index);
  if (!marks) return 'empty';
  const digits = [];
  for (let d = 1; d <= 9; d++) if (marks & (1 << d)) digits.push(d);
  return `notes ${digits.join(' ')}`;
}

function statusLabel() {
  const name = label(currentMode);
  if (currentMode === 'daily') return `Daily · ${game.label}`;
  return `${name} ${game.label}`;
}

const label = (mode) => (mode === 'daily' ? 'Daily' : mode[0].toUpperCase() + mode.slice(1));

function renderDifficultyBar() {
  for (const button of el.difficultyBar.children) {
    button.setAttribute('aria-current', String(button.dataset.difficulty === currentMode));
  }
}

function renderVeil() {
  const paused = game.status === 'paused';
  el.veil.hidden = !paused;
  el.pauseBtn.setAttribute('aria-label', paused ? 'Resume' : 'Pause');
  // the veil covers only the board: without inert, Tab would walk the pad and
  // tool row behind it and type would act on a paused game
  el.difficultyBar.toggleAttribute('inert', paused);
  el.controls.toggleAttribute('inert', paused);
  if (paused) {
    el.veilTitle.textContent = 'Paused';
    el.veilBtn.textContent = 'Resume';
  }
}

function renderBestBoard() {
  const best = store.getAllBest();
  const rows = [...DIFFICULTIES, 'daily'].filter((d) => best[d]);
  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.textContent = 'No finishes yet.';
    tr.appendChild(td);
    el.bestRows.replaceChildren(tr);
    return;
  }
  el.bestRows.replaceChildren(
    ...rows.map((d) => {
      const b = best[d];
      const tr = document.createElement('tr');
      const cellsData = [label(d), formatTime(b.timeMs), String(b.mistakes), `${b.hints}/${HINT_LIMIT}`];
      for (const text of cellsData) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
      }
      return tr;
    }),
  );
}

// ---------------------------------------------------------------------------
// game loading
// ---------------------------------------------------------------------------

function specFor(mode) {
  if (mode === 'daily') return dailySpec();
  const list = PUZZLES[mode] ?? PUZZLES.easy;
  const index = store.getPuzzleIndex(mode) % list.length;
  const [puzzle, solution] = list[index];
  return { puzzle, solution, key: `${mode}:${index}`, difficulty: mode, label: String(index + 1) };
}

function loadGame(mode, { resume = true } = {}) {
  // whatever the player had on screen is about to be replaced: write it down
  // first, or the last debounce window of moves vanishes with the old Game
  flushSave();
  const spec = specFor(mode);
  currentSpec = spec;
  // a different board, or a fresh one: the digit in hand belonged to the old grid
  padDigit = EMPTY;
  padDigitCell = -1;
  if (resume) {
    const saved = store.loadSave(spec.key);
    if (saved) {
      const restored = Game.fromJSON(saved, spec);
      if (restored) {
        game = restored;
        return { resumed: true, won: game.status === 'won' };
      }
    }
  }
  game = new Game(spec);
  game.start();
  return { resumed: false };
}

function startNew(mode) {
  flushSave();
  currentMode = mode;
  if (mode !== 'daily') {
    // the game on screen is finished with: the cursor moves on and its save
    // slot becomes unreachable, so free it now instead of leaking the key
    store.clearSave(specFor(mode).key);
    store.setPuzzleIndex(mode, (store.getPuzzleIndex(mode) + 1) % PUZZLES[mode].length);
    lastNonDaily = mode;
  }
  store.setDifficulty(mode);
  const spec = specFor(mode);
  currentSpec = spec;
  padDigit = EMPTY;
  padDigitCell = -1;
  store.clearSave(spec.key);
  game = new Game(spec);
  game.start();
  hideModals();
  render();
  focusSelected();
}

function selectDifficulty(mode) {
  if (mode === currentMode) {
    // the daily is fixed for the date: replaying it has no next puzzle to move
    // to, and startNew would clear the save the player is partway through
    if (mode === 'daily') return;
    startNew(mode);
    return;
  }
  if (mode !== 'daily') lastNonDaily = mode;
  currentMode = mode;
  store.setDifficulty(mode);
  const loaded = loadGame(mode);
  hideModals();
  render();
  if (loaded.won) showWin(false);
  focusSelected();
}

// ---------------------------------------------------------------------------
// input
// ---------------------------------------------------------------------------

function focusSelected() {
  if (game.selected < 0) game.select(0);
  // a paused or won board takes no selection: the veil owns focus until it lifts
  if (game.selected < 0) return;
  cells[game.selected].button.focus({ preventScroll: true });
}

function moveSelection(dr, dc) {
  const from = game.selected >= 0 ? game.selected : 0;
  const next = cellIndex(
    Math.min(SIZE - 1, Math.max(0, rowOf(from) + dr)),
    Math.min(SIZE - 1, Math.max(0, colOf(from) + dc)),
  );
  game.select(next);
  render();
  // focus follows the selection, not the keystroke: on a frozen board the
  // selection does not move, so neither does the caret
  cells[game.selected >= 0 ? game.selected : from].button.focus({ preventScroll: true });
}

// the mistake flash: WAAPI owns the timing now — the old class + setTimeout
// pair raced the re-render window and a second mistake mid-flash was a no-op.
// Reduced motion keeps the static is-wrong background and skips the flash.
function flashError(cell) {
  const button = cells[cell]?.button;
  if (!button?.animate || reduceMotionQuery.matches) return;
  const styles = getComputedStyle(document.documentElement);
  button.animate(
    [
      { backgroundColor: styles.getPropertyValue('--error').trim() },
      { backgroundColor: styles.getPropertyValue('--error-soft').trim() },
    ],
    { duration: 420, easing: 'ease-out' },
  );
}

function input(cell, digit) {
  const result = game.input(cell, digit);
  if (result.changed) {
    // what the player is working with now: the stamp decides, not the key —
    // a locked pad press places the armed digit, never the one pressed
    padDigit = game.lockActive() ? game.lockedDigit : digit;
    padDigitCell = cell;
  }
  // the square lets go because its note is gone; the armed digit and the lock stay put
  if (result.noteRemoved) game.clearSelection();
  if (result.changed && result.mistake) flashError(cell);
  if (result.changed) {
    saveSoon();
    if (game.status === 'won') showWin(true);
  }
  render();
}

function erase() {
  const cell = game.selected;
  const result = game.erase(cell);
  if (result.changed) {
    // the lit digit was about this cell, and this cell no longer holds it
    if (cell === padDigitCell) {
      padDigit = EMPTY;
      padDigitCell = -1;
    }
    // the square lets go because its note is gone; the armed digit and the lock stay put
    if (result.noteRemoved) game.clearSelection();
    saveSoon();
    render();
  }
}

/** Shift+digit: wipe every player-entered copy of that digit in one undo step. */
function clearAll(digit) {
  const result = game.clearDigit(digit);
  if (result.changed) {
    saveSoon();
    render();
  }
}

function doHint() {
  const result = game.hint();
  if (!result.changed) {
    if (game.hints >= HINT_LIMIT && !reduceMotionQuery.matches) {
      el.hintBtn.animate?.([{ opacity: 1 }, { opacity: 0.4 }, { opacity: 1 }], { duration: 320 });
    }
    return;
  }
  if (game.status === 'won') showWin(true);
  saveSoon();
  render();
  focusSelected();
}

function step(delta) {
  if (delta < 0 ? game.undo() : game.redo()) {
    saveSoon();
    render();
    focusSelected();
  }
}

function togglePause() {
  if (game.status === 'won') return;
  game.togglePause();
  saveSoon();
  render();
  if (game.status === 'paused') el.veilBtn.focus();
  else focusSelected();
}

// board clicks + pointer drag-to-select
let pointerDown = false;
el.board.addEventListener('pointerdown', (event) => {
  const cell = cellFromEvent(event);
  if (cell < 0) return;
  // touch pointers are implicitly captured by the cell pressed down, so
  // pointerover would never fire for the cells dragged over: release it and
  // drag-to-select works with a finger, not just a mouse
  if (event.target.hasPointerCapture?.(event.pointerId)) event.target.releasePointerCapture(event.pointerId);
  pointerDown = true;
  game.select(cell);
  render();
  cells[cell].button.focus({ preventScroll: true });
  // number lock: the press stamps the armed note, so a tap is the whole action.
  // Dragging stays selection-only, so a stroke never paints a run of marks
  if (game.lockActive()) input(cell, game.lockedDigit);
});

// drag repaints coalesce to one render per frame: pointermove fires far faster
// than the display refreshes, and render() syncs all 81 cells
let dragRenderQueued = false;
function dragRender() {
  if (dragRenderQueued) return;
  dragRenderQueued = true;
  requestAnimationFrame(() => {
    dragRenderQueued = false;
    render();
  });
}

const dragSelect = (event) => {
  if (!pointerDown) return;
  const cell = cellFromEvent(event);
  if (cell < 0 || cell === game.selected) return;
  game.select(cell);
  dragRender();
};
el.board.addEventListener('pointerover', dragSelect);
// belt and braces: if a browser keeps the capture, pointermove still fires and
// elementFromPoint reports the cell actually under the pointer
el.board.addEventListener('pointermove', (event) => {
  if (!pointerDown) return;
  const under = document.elementFromPoint(event.clientX, event.clientY);
  dragSelect({ target: under });
});

window.addEventListener('pointerup', () => {
  pointerDown = false;
});
window.addEventListener('pointercancel', () => {
  pointerDown = false;
});

function cellFromEvent(event) {
  const target = event.target instanceof Element ? event.target.closest('.cell') : null;
  return target ? Number(target.dataset.index) : -1;
}

function toggleLock() {
  game.toggleNumberLock();
  saveSoon();
  render();
}

for (const button of el.pad.children) {
  button.addEventListener('click', (event) => {
    const digit = Number(button.dataset.digit);
    if (event.shiftKey) clearAll(digit);
    // the pad's other job while locked: choose which digit the board stamps
    else if (game.numberLock) {
      if (game.chooseLockedDigit(digit)) saveSoon();
      render();
    } else input(game.selected, digit);
  });
}

el.undoBtn.addEventListener('click', () => step(-1));
el.redoBtn.addEventListener('click', () => step(1));
el.eraseBtn.addEventListener('click', erase);
el.notesBtn.addEventListener('click', () => {
  game.toggleNotesMode();
  saveSoon();
  render();
  focusSelected();
});
el.lockBtn.addEventListener('click', () => {
  game.toggleNumberLock();
  saveSoon();
  render();
  // releasing the lock clears the selection on purpose; re-focusing would undo it
  if (game.numberLock) focusSelected();
});
el.hintBtn.addEventListener('click', doHint);
el.newBtn.addEventListener('click', () => startNew(currentMode === 'daily' ? lastNonDaily : currentMode));
el.pauseBtn.addEventListener('click', togglePause);
el.veilBtn.addEventListener('click', togglePause);

for (const button of el.difficultyBar.children) {
  button.addEventListener('click', () => selectDifficulty(button.dataset.difficulty));
}

// ---------------------------------------------------------------------------
// keyboard
// ---------------------------------------------------------------------------

const MOVES = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  k: [-1, 0],
  j: [1, 0],
  l: [0, 1],
};

// Keys whose auto-repeat helps: holding an arrow (or j/k/l) walks the
// selection. Every other binding is a one-shot action.
const REPEATS = new Set(Object.keys(MOVES));

window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const key = event.key;

  // shift+digit arrives as a shifted symbol ('%'), so fall back to the physical
  // key code; key alone is what synthetic events provide
  const typed = /^[1-9]$/.test(key) ? key : /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1];

  // Auto-repeat belongs to movement only: holding h burns all three hints,
  // holding x restarts the puzzle over and over, and holding n/t/p chatters
  // every tick. A repeated digit is still swallowed so it cannot type into the page.
  if (event.repeat) {
    if (typed) event.preventDefault();
    if (!REPEATS.has(key)) return;
  }

  // a modal owns the keyboard while it is open: Enter and Esc belong to the
  // dialog, and board bindings (x, t, digits, ...) must not fire behind it
  if (el.winModal.open || el.helpModal.open) {
    // ? still toggles the shortcuts panel closed, mirroring the old behaviour
    if (key === '?' && el.helpModal.open) {
      event.preventDefault();
      hideModals();
    }
    return;
  }

  // locked pad digits never fill; the keyboard keeps its board meaning, so a
  // digit arms that number and stamps it into the selected cell in one keystroke
  if (typed && game.numberLock && !event.shiftKey) {
    event.preventDefault();
    game.chooseLockedDigit(Number(typed));
    input(game.selected, Number(typed));
    return;
  }

  if (typed) {
    event.preventDefault();
    if (event.shiftKey) clearAll(Number(typed));
    else input(game.selected, Number(typed));
    return;
  }

  if (key === 'Backspace' || key === 'Delete' || key === '0') {
    event.preventDefault();
    erase();
    return;
  }

  if (key === 'n' || key === 'N') {
    event.preventDefault();
    // shift+n is the number lock; plain n stays the notes toggle
    if (event.shiftKey) toggleLock();
    else {
      game.toggleNotesMode();
      saveSoon();
      render();
    }
    return;
  }

  if (key === 'u' || key === 'U') {
    event.preventDefault();
    step(-1);
    return;
  }

  if (key === 'r' || key === 'R') {
    event.preventDefault();
    step(1);
    return;
  }

  if (key === 'h' || key === 'H') {
    event.preventDefault();
    doHint();
    return;
  }

  if (key === 'p' || key === 'P' || key === ' ') {
    // Space on a focused control belongs to that control (Notes, Hint, ...):
    // preventing it here would cancel the button's native activation
    if (key === ' ' && event.target instanceof HTMLElement && event.target.closest('button:not(.cell)')) return;
    event.preventDefault();
    togglePause();
    return;
  }

  if (key === 'x' || key === 'X') {
    event.preventDefault();
    startNew(currentMode === 'daily' ? lastNonDaily : currentMode);
    return;
  }

  if (key === 't' || key === 'T') {
    event.preventDefault();
    toggleTheme();
    return;
  }

  if (key === '?' || (key === '/' && event.shiftKey)) {
    event.preventDefault();
    el.helpModal.showModal();
    return;
  }

  if (key.startsWith('Arrow')) {
    event.preventDefault();
    const [dr, dc] = MOVES[key];
    moveSelection(dr, dc);
    return;
  }

  if (key === 'j' || key === 'k' || key === 'l') {
    event.preventDefault();
    const [dr, dc] = MOVES[key];
    moveSelection(dr, dc);
  }
});

// ---------------------------------------------------------------------------
// modals
// ---------------------------------------------------------------------------

/** Closes every open dialog; native close() moves focus back and lifts inert. */
function hideModals() {
  if (el.winModal.open) el.winModal.close();
  if (el.helpModal.open) el.helpModal.close();
}

function showWin(celebrate) {
  const timeMs = game.elapsedMs();
  // resuming an already-finished board (or adopting another tab's win) shows
  // the modal without celebrating: re-reporting its time on every look would
  // rewrite the record with a clock that includes the time spent looking at it
  const recorded = celebrate
    ? store.recordBest(currentMode, { timeMs, mistakes: game.mistakes, hints: game.hints })
    : { isRecord: false };
  el.winTime.textContent = formatTime(timeMs);
  el.winMistakes.textContent = String(game.mistakes);
  el.winHints.textContent = `${game.hints}/${HINT_LIMIT}`;
  const best = store.getBest(currentMode);
  el.winBest.textContent = best ? formatTime(best.timeMs) : formatTime(timeMs);
  el.winKicker.textContent = label(currentMode) + (currentMode === 'daily' ? '' : ` ${game.label}`);
  el.winTitle.textContent = celebrate ? titles(game.mistakes, game.hints) : 'Already solved';
  el.winNote.hidden = !recorded.isRecord;
  el.winNew.textContent = currentMode === 'daily' ? `Play ${label(lastNonDaily)}` : 'Next puzzle';
  el.winNew.dataset.mode = currentMode === 'daily' ? lastNonDaily : currentMode;
  if (recorded.isRecord) {
    // set before the dialog goes up: a page-level live region is inert while a
    // modal dialog is open, so this is the last moment it can be heard
    el.live.textContent = `New best time, ${formatTime(timeMs)}`;
  }
  // showModal(): top layer, trapped focus, page inert, Esc and back gesture
  if (pointerDown) {
    // A win stamped from the board pointerdown handler (number-lock tap) would
    // open the dialog mid-gesture: the page goes inert, the tap's own
    // pointerup/click lands outside the fresh dialog, and closedby="any" reads
    // that click as a dismissal — the modal blinks shut. Wait for the gesture to
    // fully land, then open on a clean task.
    const open = () => {
      window.removeEventListener('pointercancel', open);
      if (game.status === 'won') el.winModal.showModal(); // stale-open guard
    };
    window.addEventListener('pointerup', () => setTimeout(open, 0), { once: true });
    window.addEventListener('pointercancel', open, { once: true });
  } else {
    el.winModal.showModal();
  }
  store.clearSave(game.key);
}

function titles(mistakes, hints) {
  if (mistakes === 0 && hints === 0) return 'Flawless.';
  if (mistakes === 0) return 'Clean solve.';
  if (mistakes <= 2) return 'Nice.';
  return 'Done.';
}

el.winClose.addEventListener('click', () => {
  hideModals();
  focusSelected();
});

el.winNew.addEventListener('click', () => startNew(el.winNew.dataset.mode || currentMode));
el.helpClose.addEventListener('click', () => {
  hideModals();
  focusSelected();
});

// Esc, scrim clicks and the back gesture are the dialog's own (closedby="any"
// where supported); land back on the selected cell however the win dialog ends,
// the way the old close buttons did.
el.winModal.addEventListener('close', () => focusSelected());

// ---------------------------------------------------------------------------
// persistence + clock
// ---------------------------------------------------------------------------

let saveTimer = 0;
function saveSoon() {
  clearTimeout(saveTimer);
  // capture the board this save belongs to: switching puzzles replaces `game`,
  // and a late timer must not write the new board into the old board's slot
  const target = game;
  if (!target) return;
  // the guard belongs in the timer: a win can land while the save is in flight,
  // and showWin has already cleared the save
  saveTimer = setTimeout(() => {
    if (target !== game || target.status === 'won') return;
    store.saveGame(target.toJSON());
  }, 150);
}

/** Writes the current board now: a debounce can be frozen or dropped at a handover. */
function flushSave() {
  clearTimeout(saveTimer);
  if (game && game.status !== 'won') store.saveGame(game.toJSON());
}

// clock tick: saves happen on mutation, tab-hide and unload, so this only repaints
setInterval(() => {
  if (game && game.status === 'playing' && game.runFrom >= 0) {
    el.clock.textContent = formatTime(game.elapsedMs());
  }
}, 500);

// auto-pause when the tab goes away, so the clock reflects attention
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && game.status === 'playing' && game.runFrom >= 0) {
    game.pause();
    render();
  }
  if (document.hidden && game && game.status !== 'won') {
    // flush now, not via saveSoon: the debounce can be frozen before it runs
    store.saveGame(game.toJSON());
  }
});

// iOS Safari does not fire beforeunload on navigate/background: pagehide is
// the reliable last write, and visibilitychange above already covers tab-hide.
// No beforeunload listener: its mere presence disqualifies the page from
// bfcache, forcing a full re-boot on back-navigation.
const flush = () => {
  if (game && game.status !== 'won') store.saveGame(game.toJSON());
};
window.addEventListener('pagehide', flush);

// A second tab on the same puzzle used to clobber this one silently: its
// autosave overwrote this board's slot and nobody noticed. Adopt the write
// instead - storage events fire only in the *other* tabs, so this cannot loop.
// The board comes from event.newValue, never a re-read: loadSave would serve
// this tab's own last autosave back out of the store's write-through overlay.
window.addEventListener('storage', (event) => {
  if (!game || event.key !== store.saveSlotKey(game.key)) return;
  if (event.newValue === null) {
    // the other tab finished the puzzle, which cleared the slot: do not
    // resurrect it with our unfinished board
    store.clearSave(game.key);
    return;
  }
  // Validate before committing anything: adopting first would shadow this
  // tab's valid autosave with the raw event value and drop the queued save,
  // even when Game.fromJSON is about to reject the incoming board (corrupt
  // value, or a save written against an older puzzle bank)
  let incoming;
  try {
    incoming = JSON.parse(event.newValue);
  } catch {
    return; // a corrupt event value cannot be adopted; keep our board
  }
  const restored =
    incoming && incoming.key === game.key && currentSpec && Game.fromJSON(incoming, currentSpec);
  if (!restored) return;
  clearTimeout(saveTimer); // our queued save is stale next to the other tab's
  store.adoptSave(game.key, event.newValue);
  game = restored;
  if (game.selected < 0) game.select(0);
  render();
  if (game.status === 'won') showWin(false);
});

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------

function boot() {
  store.pruneOldDailySaves();
  buildBoard();
  loadGame(currentMode);
  if (game.selected < 0) game.select(0);
  render();
  if (game.status === 'won') showWin(false);
  else focusSelected();
}

try {
  boot();
} catch (err) {
  // a corrupt save is the likeliest cause; without this the page just stays
  // blank and the only way out is devtools
  console.error('sudoku failed to start', err);
  const panel = document.createElement('main');
  const heading = document.createElement('h1');
  heading.textContent = 'Sudoku could not start';
  const note = document.createElement('p');
  note.textContent = 'The saved data in this browser could not be read.';
  const fix = document.createElement('button');
  fix.type = 'button';
  fix.textContent = 'Clear saved data and reload';
  fix.addEventListener('click', () => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('sudoku.v1.')) localStorage.removeItem(key);
      }
    } catch { /* storage is already broken; reload and hope for a clean slate */ }
    location.reload();
  });
  panel.append(heading, note, fix);
  document.body.replaceChildren(panel);
}
