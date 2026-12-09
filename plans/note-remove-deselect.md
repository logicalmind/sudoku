# Plan: auto-deselect the square when its note is removed

Status: READY — scope confirmed. Two parallel tasks, strictly disjoint files.

## Context

Feature request: "when a number is selected and you are removing that number's
note from the square, it should automatically de-select the square when you
remove the note."

Confirmed scope: **de-select means clearing the cell selection only** — the armed
pad digit (`lockedDigit`), `numberLock` and `notesMode` are *not* released. It
fires on every note-removal path:

- (a) board tap while the lock is armed — `pointerdown` (app.js:552) stamps the
  locked digit, which in notes mode toggles that note off;
- (b) notes-mode pad digit / keyboard digit — the `input()` wrapper (app.js:467)
  from the pad click (:609) and keydown (:688, :695);
- (c) Backspace / Delete / 0 / the erase button — the `erase()` wrapper (:483)
  wiping all notes of an empty cell.

**Adding** a note behaves exactly as today: the tapped square stays selected and
`render()`'s same-digit test (app.js:205-206) keeps drawing dotted rings on every
square holding the lit digit's note — that predicate and its comment are not
touched. Precedent: `toggleNumberLock()` already sets `this.selected = -1` on
release (game.js:211) and the lock button deliberately skips re-focus there
(app.js:627, "releasing the lock clears the selection on purpose").

## Approach

`Game` reports the fact, `app.js` acts on it: the model stays DOM-free, the view
keeps the decision.

- `Game.input()` reports `noteRemoved` when the toggle cleared a note — including
  via the locked-digit substitution, since `digit` is replaced by `lockedDigit` at
  game.js:236 before the notes branch.
- `Game.erase()` reports `noteRemoved` when it wiped notes off an empty cell
  (game.js:271-272), never when it removed a value (:267).
- New `Game.clearSelection()` sets `this.selected = -1`; needed because `select()`
  rejects `index < 0` (game.js:191).
- The app wrappers call it before `render()`, which then reads `selected === -1`:
  `is-selected` drops, `litDigit` (app.js:190) falls back to `game.lockedDigit`
  while the lock is armed or `EMPTY` when it is not, and
  `padDigitCell === selected` can never match — the pad highlight clears with no
  extra code.

## Files to modify

| File | Owner | Work |
| --- | --- | --- |
| `js/game.js` | **Task A — worker-128** | `noteRemoved` on the `input()` (:243) and `erase()` (:272) results; new `clearSelection()`; JSDoc |
| `tests/game.test.js` | **Task A — worker-128** | new cases + the one existing assertion (:509) the flag changes |
| `js/app.js` | **Task B — worker-64** | consume `noteRemoved` in the `input()` (:467) and `erase()` (:483) wrappers |

**Strictly disjoint.** Task A never opens `js/app.js`; Task B never opens
`js/game.js` or `tests/game.test.js`. Either branch merges first. `css/`,
`index.html`, `js/engine.js` and `dev/` stay untouched by both.

## Reuse

- The `input`/`erase` result objects — extend the shape; no new return channel,
  no callback, no new `Game` field, no new DOM class.
- `this.selected = -1` as the only representation of "nothing selected"
  (game.js:40, :211), and `render()`'s existing `litDigit`/`sameDigit`/pad logic.
- Test helpers in `tests/game.test.js`: `newGame()`, `openCells()`,
  `lockedGame(digit, { notes })` (:466), `clock()`.

## Parallel Tasks

**Task A — worker-128 (Splash-JJMac128/QFN), owns `js/game.js` + `tests/game.test.js` only.**
Adds note-removal reporting and `clearSelection()` with node:test cases. Acceptance:
`npm test` green (77 existing + new); new titles are full lowercase sentences;
undo/redo, pause-rejects-input, selection-frozen-behind-the-veil and win invariants
not regressed; no Node-only APIs in `js/`.

**Task B — worker-64 (Splash-JJMac64/Qwen4-35B-A3B), owns `js/app.js` only.**
Wires the deselect into both wrappers; note-add path unchanged and pointerdown
stamp, `dragSelect`, lock release and pause behaviour otherwise byte-identical.
Acceptance: `npm test` green in its worktree (app.js is not unit-tested, so this
only proves no collateral breakage); `git diff --name-only` lists `js/app.js`
alone; no Node-only APIs; JSDoc/comment style matches surroundings. Its worktree
will **not** contain Task A's `game.js`: `clearSelection`/`noteRemoved` are
contract-only there — never stub them into `game.js`; integration review verifies the match.

## Locked Contracts

**`Game.input(cell, digit)` → `{ changed: boolean, mistake?: boolean, noteRemoved?: boolean }`.**
`noteRemoved: true` **iff** this call toggled a pencil note OFF, including via
the locked-digit path in notes mode. Note-adds, fills and no-ops return the key
**absent** — omit it, never write `noteRemoved: false`: ten assertions compare
whole result objects (`assert.deepEqual(game.input(...), { changed: true })` at
:505 — a locked note *add* — plus :520/:525/:527/:546/:548/:558/:593/:609). `changed`/`mistake` semantics unchanged. Exactly one
assertion changes: **:509** (`'a second tap lifts the mark'`, a note removal)
becomes `{ changed: true, noteRemoved: true }`.

**`Game.erase(cell)` → `{ changed: boolean, noteRemoved?: boolean }`.**
`noteRemoved: true` iff the call wiped notes from an *empty* cell. Value removal
(:267), a given, `cell < 0`, an already-empty cell and the pause veil return the
key absent.

**New `Game.clearSelection()`**, beside `select()` (game.js:189):
`if (this.status !== 'playing') return; this.selected = -1;` — i.e.
**status-guarded**, like `select()` and `toggleNumberLock()`. Decision recorded
after checking persistence: `selected` is written by `toJSON()` (game.js:350) and
clamped on load (`fromJSON` :381 maps out-of-range to `-1`), so `-1` is already a
legal saved value — persisting it cannot regress autosave (it is the same value
`toggleNumberLock()` saves). The guard costs nothing because `noteRemoved` is
only ever true while playing, and it preserves the invariant asserted at
tests/game.test.js:646 ("the selection is frozen with the board"). JSDoc states
*why* the method exists: `select()` cannot take `-1`.

**app.js consumption rule.**
- `input()` wrapper: after the `if (result.changed) { padDigit…; padDigitCell = cell; }`
  block (:469-474), before `render()`: `if (result.noteRemoved) game.clearSelection();`
- `erase()` wrapper: inside the existing `if (result.changed)` block, after the
  `cell === padDigitCell` reset (:488-491): `if (result.noteRemoved) game.clearSelection();`
- No new `saveSoon()` (already present) and **no `focusSelected()`**: it opens
  `if (game.selected < 0) game.select(0)` (app.js:432) and would re-select cell 0,
  undoing the deselect.
- Do not reset `padDigit`/`padDigitCell` in the new line — `litDigit` dies because
  `selected` is `-1` (`padDigitCell === selected` is false), and leaving them lets
  a later re-tap of that cell re-light the digit exactly as today.

**Edge cases (agreed, no extra code).**
- Lock armed: `litDigit` stays `lockedDigit`, so same-digit rings and the pressed
  pad key remain while only the square's `is-selected` ring clears — "the digit
  stays armed, the square lets go".
- Drag after a stamp: `pointerdown` stamps and deselects before `pointerup`, then
  `dragSelect` (:567) re-selects the cell under the finger (its `cell === game.selected`
  guard can no longer match). **Left unchanged** — drag is selection-only, harmless.
- Undo does not restore selection and `focusSelected()` after `step(-1)` falls back
  to `select(0)` — matches existing invariants, no change.
- No re-focus after `clearSelection()` (mirrors app.js:627): DOM focus stays on the
  button, and `render()` moves `tabIndex = 0` to cell 0 via `roving`.
- Out of scope: `doHint()` (app.js:506) sets `selected` itself; `clearAll` /
  `clearDigit` never report notes, so they deselect nothing.

## Steps

Task A — `worker-128`, owns `js/game.js` + `tests/game.test.js`:
- [ ] A1. `input()`: read the bit before `this.notes[cell] ^= 1 << digit` (:242),
      return `{ changed: true, ...(wasSet ? { noteRemoved: true } : {}) }`; the fill
      branch keeps `{ changed, mistake }`; extend the JSDoc at :226-231.
- [ ] A2. `erase()`: `{ changed: true, noteRemoved: true }` on the notes-wipe path
      (:272) only; value path (:267) untouched; extend its JSDoc.
- [ ] A3. `clearSelection()` next to `select()` with the status guard and a
      why-comment (`select()` rejects -1; removing a note must still let go).
- [ ] A4. Update :509 to `{ changed: true, noteRemoved: true }`; confirm :505,
      :546, :548, :558, :593, :609 still pass unedited.
- [ ] A5. New tests, lowercase sentence titles, near the notes/lock blocks:
      - `notes mode reports which toggle removed a mark and which added one` —
        add → `{ changed: true }` exactly, remove → `noteRemoved: true`, and the
        locked-digit path in notes mode reports the same way;
      - `erase reports note removal only when notes were wiped from an empty cell` —
        value erase absent, note wipe set, empty cell no-op, given no-op;
      - `clearSelection lets go of the square and survives a save round-trip` —
        `select(a)` → `clearSelection()` → `-1`; `toJSON`/`fromJSON` restores `-1`;
        `numberLock`/`notesMode` untouched; frozen behind the pause veil.
- [ ] A6. `npm test` green; commit on the branch.

Task B — `worker-64`, owns `js/app.js`:
- [ ] B1. Add the two `if (result.noteRemoved) game.clearSelection();` lines at the
      locked positions, each with a one-line why-comment (the square lets go
      because its note is gone; the armed digit and the lock stay put).
- [ ] B2. Leave `litDigit`, `sameDigit`, `padDigit`/`padDigitCell`, `pointerdown`,
      `dragSelect`, `focusSelected` and `doHint` untouched; no new imports.
- [ ] B3. `git diff --name-only` shows `js/app.js` only; `npm test` green.
- [ ] B4. Manual pass below; commit on the branch.

## Verification

- `npm test` → `tests 77 / pass 77 / fail 0` on Task B's branch; Task A's branch
  reports 77 + 3 new with `fail 0`.
- Targeted: `node --test-name-pattern="note" --test "tests/*.test.js"` and
  `node --test-name-pattern="selection" --test "tests/*.test.js"` (flag before `--test`).
- After merge: `grep -n "clearSelection\|noteRemoved" js/game.js js/app.js tests/game.test.js`
  — every app.js read has a matching game.js write.
- `npm run serve` → http://localhost:8173/ :
  - notes on + lock armed on 5: tap an empty cell → note appears, square stays
    selected, dotted rings on the other 5-noted squares; tap again → note gone and
    the selection ring clears while pad 5 stays armed/pressed;
  - same toggle through the pad digit (lock off) and the `5` key: off deselects, on
    selects;
  - Backspace / Delete / 0 / erase button on an empty noted cell → notes gone and
    deselects; on a filled cell → value gone, selection kept;
  - lock release still deselects, `n` / `shift+n` stay independent, arrows resume
    from cell 0, and pause still rejects digits, erase and hints.

## Merge plan

1. `git merge --no-ff <task-a>` then `git merge --no-ff <task-b>` into the starting
   branch (`main`); order is irrelevant, the file sets are disjoint.
2. `npm test` once on the merged tree, re-run the serve checklist with both changes
   live, and confirm `js/app.js` calls only what `js/game.js` exports.
3. Delete both worktrees and branches once the merged run is green; prepend the
   milestone to `PROGRESS.md`.
