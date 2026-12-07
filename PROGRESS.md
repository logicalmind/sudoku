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

## 2026-12-06 12:04

### Completed

- Full technical audit (architecture map, bug hunt, test-gap analysis); every
  finding fixed, one commit each:
  - `3140edd` — a JSON-primitive `sudoku.v1.cursor` threw in
    `setPuzzleIndex` (strict-mode property assignment), crashing `startNew`
    mid-flight after `currentMode` flipped. Now degrades to a fresh cursor.
  - `e3ed553` — cross-tab storage handler dropped the queued autosave and
    committed the raw event value into the overlay *before* validating it;
    a rejected adoption poisoned the slot. Validate (parse → key → fromJSON)
    first, adopt only what `Game` accepts.
  - `b740c49` — best-time records sanitized `timeMs` only; corrupt/missing
    `mistakes`/`hints` rendered as `undefined`. Companions now sanitize on
    read and write; `Game.fromJSON` also stops trusting key/difficulty/label.
  - `f449387` + `3140edd` tests — the two highest-value missing cases:
    primitive-cursor read/write, and mistake accounting across undo *and*
    redo (re-entry charges again, redo replays free).
  - `c825bea` — `findConflicts` docstring no longer claims it flags empty
    cells.
- Left as-is (policy, documented here so it is not re-litigated): mistake
  re-charge on undo+retype, `parsePuzzle` junk-tolerance, hidden notes on
  given cells, keyboard `x` bypassing the disabled daily New button.

### Current State

- 76 tests pass. `main` carries the five audit fixes on top of `ef36832`.
- Deployment verified after push (see the run linked in the commit thread);
  the retry chain in `pages.yml` remains load-bearing.

### Next Steps

- Nothing open from the audit. Candidate future work: a DOM-level test
  harness (jsdom or Playwright) to cover `app.js` invariants like the
  `saveSoon` handover guard, which are currently untestable.

