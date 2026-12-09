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

## 2026-12-06 22:05

### Completed

- Web modernization plan executed end-to-end (`plans/web-modernization.md`,
  14 steps, one commit each, 77 tests green):
  - native `<dialog>` modals with `closedby="any"` + form-method close buttons
    (`08a8489`), Forced Colors Mode restatement (`f12e3c4`), safe-area insets
    (`b64444d`), 24px/44px touch-target floors with flex-wrap pad/tool rows
    (`639bd24`), pause-veil `inert` (`c49154b`), one polite `role="status"`
    live region — best-time written before `showModal()` because page-level
    regions go inert behind dialogs (`d13d801`).
  - theme now follows the OS until overridden: `store.clearTheme()`,
    `matchMedia('change')` listener, `<meta name="color-scheme">` synced in
    both the inline script and the cascade (`dee0b02`, `0d511ac`, tests in
    `e1cb757`). AGENTS.md documents the Baseline compat policy (`61ecc98`).
  - `<meta name="text-scale" content="scale">` + rem type + em breakpoints
    (`395caa9`); container queries on `.toolrow`/`.difficulty-bar`
    (`a26cd27`); reduced motion flipped to per-animation `no-preference`
    opt-in (`99b6ff7`); mistake flash is now WAAPI and `beforeunload` is gone,
    keeping the page bfcache-eligible (`be52628`).
- `legacy-scan` re-run: **0 findings** (was 2). Playwright smoke passed:
  help/win dialogs (focus trap, scrim light-dismiss, Esc, `?`), theme toggle
  stores then clears on OS match, pause `inert`, mistake flash + live
  announcements, full solve → win modal with best-time announcement, 320px
  reflow with no x-overflow, dark theme at desktop.

### Current State

- `main` = `be52628`, 77 tests pass. Compat policy: Baseline widely-available
  unconditionally; NA/LA only where absence degrades silently.
- P2 backlog stays in `plans/web-modernization.md` (light-dark() token
  collapse, invoker commands, content-visibility, scheduler.yield).

### Next Steps

- Optional manual pass in a headed browser: Forced Colors emulation, 200%
  text scale, OS text-scale on, and the DevTools Back/forward-cache panel
  (headless Chromium here never reports `persisted: true`, even for control
  pages, so bfcache could not be confirmed programmatically).
- DOM-level test harness (jsdom/Playwright) for `app.js` invariants remains
  the standing candidate for future work.


