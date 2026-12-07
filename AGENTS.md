# AGENTS.md

Vanilla HTML/CSS/JS Sudoku. No dependencies, no build step, no bundler. ESM
(`"type": "module"`), Node >= 22. Run `npm test` before handing over any change.

## 1. Build, Lint, Test

| Command | What it does |
| --- | --- |
| `npm test` | `node --test "tests/*.test.js"` — 73 tests, bare runtime, nothing to install |
| `node --test-name-pattern="<substring>" --test "tests/*.test.js"` | One test by name — the flag must precede `--test` |
| `npm run serve` | Static server on `http://localhost:8173/` (`PORT=9000` to move) |
| `npm run puzzles` | Regenerate `js/puzzles.js` (`COUNT=12 SEED=20261202` by default) |

There is **no linter or formatter configured** — match the surrounding style
(2-space indent, semicolons, single quotes, JSDoc on exported functions).
CI is `.github/workflows/pages.yml`: `npm test` must pass, then only
`index.html`, `css/` and `js/` are uploaded to GitHub Pages. `dev/` and `tests/`
never ship, but `js/` must stay shippable as-is — import paths need the `.js`
extension and no Node-only APIs may appear in `js/`.

## 2. Architecture & Boundaries

| File | Responsibility | Hard boundary |
| --- | --- | --- |
| `js/engine.js` | Pure rules: `UNITS`, `PEERS`, candidates, conflicts, `formatTime` | No state, no DOM, no Node APIs. Imported by page, `dev/` and tests |
| `js/game.js` | `Game`: grid, notes, history, hints, mistakes, clock | No DOM, no storage. Clock injectable via `spec.now` for tests |
| `js/store.js` | `createStore(source)` localStorage wrapper | Every read defensive; corrupt data degrades to "no data", never throws |
| `js/daily.js` | One puzzle per local calendar day via FNV-1a + mix | Reads the bank only; no solver |
| `js/puzzles.js` | **Generated data — never hand-edit.** `[puzzle, solution]`, 81 chars, `.` = empty | Regenerate with `npm run puzzles` |
| `js/app.js` | Module entry from `index.html`: DOM, input, autosave, modals, theme | The only file that touches `document` |
| `css/styles.css` | Theming via `[data-theme]` + custom properties, native `<dialog>` modals, forced-colors state | `--d1`–`--d9` digit hues exist in both themes, each >= 4.5:1 contrast |

| `dev/` | `solver.mjs` (solve/rate), `tiers.mjs` (bands + gates), `generate-puzzles.mjs`, `serve.mjs` | Never loaded by the page; `tests/puzzles.test.js` imports solver + tiers |

`index.html` loads `js/app.js` as a module and carries a tiny inline script that
picks the theme before first paint — if the default theme changes, change it in
both places. The inline script also syncs `<meta name="color-scheme">`; keep the
two in step.

Compatibility policy (see `plans/web-modernization.md`): Baseline widely
available features are adopted unconditionally; newly available or limited
availability features (`closedby="any"`, `container queries` guards, etc.) are
only used where absence degrades silently — never write prescribed-fallback
paths for them. `js/` ships with no polyfills or CDN imports.

The central invariant: **the browser never solves anything.** Every puzzle ships
with its solution, so hint, mistake check and the win test are table lookups.
Keep solver logic in `dev/`.

Storage keys are `sudoku.v1.*` (`save.<key>` one slot per puzzle, `theme`,
`difficulty`, `cursor`, `best`). `theme` absent means "follow the OS":
`clearTheme()` removes the key rather than writing a value, and the app only
writes it on an explicit toggle that differs from the OS preference. Cross-tab
adoption (`adoptSave`) and the legacy single-slot migration are tested — preserve
both when touching `store.js`.

## 3. Conventions

- ESM named exports; `Game` is the only class. Plain functions elsewhere.
- Comments explain *why* (a bug, a browser quirk), not *what*. Keep them dense.
- Tests use `node:test` + `node:assert/strict`, hand-written doubles
  (`fakeStorage`, `clock()` with `advance`), no mocking library. Test titles are
  full lowercase sentences — write the next one the same way.
- Invariants the suite protects; do not regress them:
  - a win requires matching the solution, not merely a full grid;
  - undo restores the board but **not** the mistake counter or hint budget;
  - paused rejects input, erase, hints and undo/redo;
  - notes never live in a filled cell, and a fill prunes that digit from peers;
  - `dev/tiers.mjs` is the single source of truth for clue bands + technique
    gates (`expert` = rating `null`, i.e. needs a guess).

## 4. Session Continuity (`PROGRESS.md`)

- At session start, read `PROGRESS.md` before proposing changes.
- On finishing a milestone, or when asked to save progress, prepend a dated
  entry (`## YYYY-MM-DD HH:MM`, local time) with **Completed**, **Current
  State**, **Next Steps**. Keep the file under ~80 lines; trim oldest entries.
