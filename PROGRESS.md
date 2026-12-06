# PROGRESS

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

## 2026-12-06 00:54

### Completed

- Diagnosed the red Pages run on `3711431`: `test` passed and the artifact
  uploaded fine, but `actions/deploy-pages@v5` was refused three times by the
  Pages backend (`Deployment failed, try again later.`, i.e.
  actions/deploy-pages#418). Artifact content verified byte-identical to the
  previous successful deploy; the commit only added `AGENTS.md`, which never
  ships.
- Hardened `.github/workflows/pages.yml`: three deploy attempts with 15s/30s
  settle delays, `continue-on-error` on each attempt, a `deploy` step that
  re-exports `page_url` from whichever attempt won (the environment URL still
  resolves), and a gate step that fails the job only if all three are refused.
- Proved it on the first push: `0448b8b` attempt 1 got the same backend
  rejection, retry 1 deployed at 08:51:25Z. Run 47629964461 green, 73 tests
  pass.

### Current State

- `main` = `0448b8b`, deployed and live at https://logicalmind.github.io/sudoku/.
- No linter/formatter in the repo; CI is `.github/workflows/pages.yml`
  (`npm test` then stage `index.html`, `css/`, `js/`).
- The Pages backend flake is still active repo-wide — first deploy attempts
  are being rejected, so the retry chain is load-bearing.

### Next Steps

- If a run ever goes red at the gate step, the backend is refusing all three
  attempts: re-run the workflow, and push a new commit if the same SHA keeps
  being rejected (`pages_build_version` is `GITHUB_SHA`, so same-SHA reruns
  reproduce the failure).
- Never recover a failed Pages deploy with `gh run rerun --failed` — it re-runs
  `upload-pages-artifact` and deploy-pages then aborts with "Multiple artifacts
  named github-pages". Use a full rerun or a new commit.
