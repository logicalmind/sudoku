# Win modal blinks shut on a number-lock tap

## Context

Reported bug: *"when you select the final square, the completion dialog pops up but
immediately dismisses."* Root cause is **already confirmed** by Playwright repro in
Chromium — do not re-investigate; build on these facts.

Repro: seeded save one cell from win (`PUZZLES.easy[0]`, cell 80 empty, needs `8`), resumed
paused, `#veilBtn` tapped. Path A (keyboard digit) and path B (click cell → click pad
digit) both keep the dialog open. Path C (number lock on via Shift+N, arm `8` on the pad,
**tap** the last cell) gives `opens:1, closes:1` ~15ms later with no JS `close()` call:

```
626ms pointerdown on cell   <- board handler stamps the digit -> win -> showWin() -> showModal(), all inside pointerdown
628ms showModal()
664ms pointerup on winModal <- page behind is inert; the tap's own pointerup retargets to the dialog
665ms click on <page behind> <- trailing click lands outside the fresh dialog (scrim/body)
679ms close                 <- closedby="any" reads that click as an outside dismissal
```

Anchors (verified): `js/app.js:542` `let pointerDown = false`; `js/app.js:556`
`if (game.lockActive()) input(cell, game.lockedDigit);` — the only synchronous
`input()`-from-pointerdown call site; `js/app.js:587-591` window `pointerup`/`pointercancel`
clear the flag; `js/app.js:789` `showWin(celebrate)` ends in `el.winModal.showModal()`;
`index.html:135` `<dialog id="winModal" closedby="any">` — deliberately shipped
(`plans/web-modernization.md`), **do not remove**.

## Approach

Guard the open: if `pointerDown` is already true the win was stamped mid-gesture, so defer
`showModal()` until the gesture lands. The trailing `click` then dispatches *before* the
dialog exists, so `closedby="any"` never sees it. Validated by live monkey-patch simulation
(no codebase edits): held down → closed; +80ms after release → open; +450ms → still open,
`is-won` set.

```js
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
```

Everything else in `showWin()` stays synchronous: `store.recordBest`, the display fields,
the `el.live` announcement ("the last moment it can be heard" — still true; the modal opens
later now) and `store.clearSave(game.key)`.

## Files to modify

| File | Change | Owner |
| --- | --- | --- |
| `js/app.js` | the `pointerDown` guard around `el.winModal.showModal()` in `showWin()` (~line 812) + WHY comment | worker-64 |
| `.playwright-cli/win-modal-smoke.mjs` | throwaway smoke script; directory is gitignored → **no tracked diff** | worker-64 |

Untouched: `js/engine.js`, `js/game.js`, `js/store.js`, `js/daily.js`, `js/puzzles.js`,
`index.html`, `css/styles.css`, `tests/`, `dev/`, `AGENTS.md`, `PROGRESS.md`.
`git diff --stat` must show exactly one file.

## Reuse

- The **existing** `pointerDown` flag and its window `pointerup`/`pointercancel` listeners —
  no new module state, no new module-scope listeners.
- Existing `el.winModal` / `hideModals()` / `close`-event focus return; `game.status === 'won'`
  as the stale-open guard.
- Call sites unchanged: `input()` and `doHint()` → `showWin(true)`; `boot()` and the
  `storage`/adoptSave handler → `showWin(false)`. All non-pointer call sites see
  `pointerDown === false` and take the immediate branch.

## Locked contracts

No HTTP endpoints or DTOs exist here, so the internal contract is what is locked.

1. `showWin(celebrate)` — name, signature, return value and every call site unchanged.
2. No new exports/imports/module-level bindings. `app.js` is the entry module; nothing imports it.
3. `js/` stays shippable: no Node APIs. 2-space indent, semicolons, single quotes, comment says **why**.
4. Zero changes to `engine.js` / `game.js` / `store.js` / `index.html` / `css/`. `closedby="any"` stays.
5. Deferral behaviour (exact): `pointerDown` true → open on a `setTimeout(..., 0)` macrotask
   after the next window `pointerup`; on `pointercancel` abort unless `game.status === 'won'`.
   `pointerDown` false → open synchronously, today's behaviour.
6. Side-effect order preserved: `recordBest` → display fields → `el.live` → (`showModal`) → `clearSave`.

## Steps

### Task 1 — defer the win-modal open until the gesture lands (worker-64)

- [x] Linked worktree + branch off `main` (e.g. `win-modal-gesture-dismiss`); never commit on `main`.
- [x] Read `js/app.js:540-595` (pointer flag, board handler) and `:789-815` (`showWin`) to place the guard in context.
- [x] Replace the bare `el.winModal.showModal();` in `showWin()` with the guarded block above, keeping a comment on why `showModal` (not `show`) is still the call.
- [x] Confirm nothing else in `showWin()` moved into the deferred branch (`clearSave`, `el.live`, `recordBest` stay synchronous).
- [x] `npm test` → 80/80 (no test edits).
- [x] Write `.playwright-cli/win-modal-smoke.mjs`; run paths A/B/C + dismissal/help checks until green.
- [x] `git status --porcelain` shows only `js/app.js`. Commit with a WHY-first message.
- [x] Hand the worktree diff to reviewer-local (Splash-JJMac128/QFN, thinking high) per the cross-model review protocol; iterate before merge.

### Task 2 — orchestrator only, after merge

- [x] Prepend a dated `PROGRESS.md` entry (Completed / Current State / Next Steps) in the
      existing style. **Written by the orchestrator after merge, never by the worker** — that
      is what keeps ownership disjoint.

## Verification

```bash
cd /Users/jasonjordan/repos/sudoku
npm test                 # expect: tests 80, pass 80, fail 0
npm run serve            # http://localhost:8173/  (leave running for the smoke run)
git diff --stat main     # expect: js/app.js only
```

Playwright smoke (1.65.2 via npx; **fresh browser context per path**, each from a clean seed):

1. `context.addInitScript` seeds `localStorage` before `goto('http://localhost:8173/')`.
   `PUZZLES.easy[0]` is `[puzzle, solution]`, 81 chars, `.` = empty: 47 blanks, cell 80 is the
   last blank, `solution[80] === '8'` (verified). Slot `sudoku.v1.save.easy:0`:
   `{ v:1, key:'easy:0', difficulty:'easy', label:'1', grid: solution.slice(0,80) + '.',
   notes: Array(81).fill(0), mistakes:0, hints:0, accumulated:120000, status:'paused',
   selected:80, notesMode:false, numberLock:false, lockedDigit:0 }` — plus
   `localStorage.setItem('sudoku.v1.difficulty','easy')` (raw string, not JSON). `status` is
   ignored: `Game.fromJSON` forces `'paused'` and re-derives the win, so the board resumes
   paused and `#veilBtn` must be clicked.
2. Same init script wraps `HTMLDialogElement.prototype.showModal`/`close` and the `close` DOM
   event, pushing `{kind, t}` to `window.__log`.
3. Click `#veilBtn`, then one path per context: **A** click cell 80, press `8`;
   **B** click cell 80, click `#pad button[data-digit="8"]`; **C** Shift+N, click
   `#pad button[data-digit="8"]`, then a real press on cell 80 via
   `page.mouse.move/down/up` with a ~40ms hold. Never `dispatchEvent` synthetic pointer
   events — the bug is real-input retargeting.
4. Assert per path: `winModal.open === true` at **+450ms** after the winning input and **zero**
   `close` events within 400ms of the open. Path C also asserts the open is logged *after*
   `pointerup`.
5. Dismissal still works from an opened win dialog (re-seed between checks): **Esc** closes;
   **Close** (`#winClose`) closes and focus returns to the selected cell; a **scrim click** at
   `(5, 5)` closes.
6. Help modal unaffected: `?` opens `#helpModal`, Esc closes it.
7. Zero page/console errors across all contexts.

## Worker assignment

| Task | Worker | Exclusive files | Depends on | Review |
| --- | --- | --- | --- | --- |
| 1 — gesture-deferred win modal | `worker-64` (UI/DOM/wiring) | `js/app.js`, `.playwright-cli/win-modal-smoke.mjs` | — | reviewer-local, worktree diff |
| 2 — `PROGRESS.md` milestone entry | orchestrator | `PROGRESS.md` | task 1 merged | n/a |

**Why the graph degenerates to one implementation task.** The fix is one guarded branch in
one function of one file, and `js/app.js` is the repo's only DOM module. Splitting it would
put two workers in the same file — exactly the collision this rule prevents — so a second
parallel task would have to own something else, and nothing else needs changing:
`engine.js`/`game.js`/`store.js` are untouched (no pure-logic, state or contract work for
`worker-128`), `index.html`/`css` stay as shipped by design, and `tests/` must not gain a DOM
harness (AGENTS.md: pure `node:test` suites; verification is `npm test` + Playwright smoke).
The smoke script sits in the already-gitignored `.playwright-cli/`, adding no tracked file and
no dependency. A CSS polish or an engine "win event" refactor just to fill a lane would be
artificial work carrying real regression risk on a fix whose correct blast radius is ~12 lines.

## Risks / out of scope

- Path C now shows the dialog ~1 frame after the winning tap. Intended; the alternative
  (dropping `closedby="any"`) was explicitly rejected.
- If neither `pointerup` nor `pointercancel` ever fired the dialog would not open — but both
  are registered and already clear `pointerDown`, so a stuck flag would be a pre-existing drag bug.
- Out of scope: number-lock UX, the stamp-on-pointerdown design itself, help-modal behaviour,
  best-time ordering, any `store.js` autosave change.
