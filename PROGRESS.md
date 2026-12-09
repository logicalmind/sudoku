## 2026-12-09 00:25

### Completed

- Win-modal blink-shut fix shipped (`plans/win-modal-gesture-dismiss.md`,
  local-model plan → worker-64 worktree → QFN cross-review APPROVED → merged):
  tapping the final square with number lock on popped the completion dialog
  and instantly dismissed it. The lock stamp runs inside the board
  `pointerdown`, so `showModal()` opened mid-gesture: the page goes inert and
  the tap's own pointerup/click landed outside the fresh dialog, which
  `closedby="any"` read as a dismissal. `showWin()` now defers `showModal`
  until the gesture fully lands (`pointerup` → clean task, `pointercancel`
  fast path, `game.status === 'won'` stale-open guard); keyboard/pad wins
  still open synchronously and `recordBest`/live-region/`clearSave` stay
  synchronous. Playwright smoke: all three win paths keep the dialog
  (+450ms, 0 close events), Esc/scrim/Close dismissal and help modal
  untouched, 0 console errors. One file changed (`js/app.js`).

### Current State

- `main` = `ca1e4e2`, 80 tests pass, worktrees and temp branches removed.
- Reviewer notes (non-blocking): deferred `open()` is not idempotent against
  a pathological cancel-then-up sequence; `AGENTS.md` still says "73 tests".

### Next Steps

- DOM-level test harness (jsdom/Playwright) still the standing candidate —
  this bug class (event timing in `app.js`) is invisible to pure-logic tests.

## 2026-12-08 23:53

### Completed

- Note-remove auto-deselect shipped (`plans/note-remove-deselect.md`,
  local-model plan → parallel worker worktrees → cross-model review → merged):
  removing a square's pencil note now clears that square's selection on every
  path (lock-armed tap, notes-mode pad/keyboard digit, Backspace/Delete/0/erase
  button); adding a note keeps the square selected. `Game.input`/`erase` report
  `noteRemoved` (key absent otherwise — whole-object deepEqual tests demanded
  it), new `Game.clearSelection()` exists because `select()` rejects `-1`;
  `app.js` consumes the flag in its `input()`/`erase()` wrappers only. Armed
  digit, number lock and notes mode are untouched; `litDigit` dies naturally
  via `padDigitCell === selected`. 80 tests (+3), Playwright smoke verified all
  removal paths, value-erase keeps selection, pause rejects, lock release
  unchanged; 0 console errors.

### Current State

- `main` = `68b0278`, 80 tests pass, worktrees and temp branches removed.

### Next Steps

- DOM-level test harness (jsdom/Playwright) still the standing candidate —
  `app.js` wiring remains verified by contract-mock harness + manual smoke only.

## 2026-12-08 23:24

### Completed

- Selection restyle shipped (`plans/selection-highlight.md`, local-model plan
  → parallel worker worktrees → cross-model review → merged): the peer
  row/col/box shadow is gone (`in-peer` rule, toggle and `--peer`/`--same`
  tokens deleted from both themes); the selected cell is now `outline: 2px
  dotted var(--accent); outline-offset: -2px` with no tint or box-shadow;
  same-digit cells trade their tint for a dotted ring pinned per digit via
  `.cell.is-same-digit[data-value='N'] { outline-color: var(--dN) }` with an
  `--accent` fallback for notes-only matches; `sameDigit` in `app.js` now also
  matches empty cells whose pencil notes hold the lit digit; `PEERS` import
  pruned from `app.js` (engine untouched). One review iteration fixed three
  comment-accuracy findings; Playwright smoke verified light/dark and Forced
  Colors (solid/dotted `Highlight` restatements intact).

### Current State

- `main` = `c8c4387`, 77 tests pass, worktrees and temp branches removed.

### Next Steps

- DOM-level test harness (jsdom/Playwright) still the standing candidate —
  the class toggles and notes-aware match remain manually verified only.

