# Sudoku

A Sudoku game with a hand-built web interface: vanilla HTML/CSS/JS, no build step,
no dependencies.

**Play it: <https://logicalmind.github.io/sudoku/>** — GitHub Pages, deployed by
`.github/workflows/pages.yml`: `npm test` must pass, then `index.html`, `css/` and
`js/` are uploaded as the site artifact. `dev/` and `tests/` never ship.

```sh
npm run serve      # then open http://localhost:8173/
npm test           # 73 unit tests for the rules engine, game state, storage, puzzle bank
npm run puzzles    # rebuild js/puzzles.js from dev/solver.mjs
```

Any static file server works in place of `npm run serve`; `PORT=9000 npm run serve`
moves the port.

## How it is put together

Puzzles are **data, not generated play**. `js/puzzles.js` ships 12 puzzles per
difficulty, each as a `[puzzle, solution]` pair, produced offline by
`dev/generate-puzzles.mjs`. Nothing in `js/` solves anything: hints, mistake
checking and the win test are lookups against the shipped solution. The solver in
`dev/solver.mjs` exists only to build and rate the bank, and is never imported by
the page.

| File | Role |
| --- | --- |
| `js/engine.js` | Pure rules: units, peers, candidates, conflicts. No state, no DOM. |
| `js/game.js` | `Game`: grid, notes, history, clock, hints. No DOM. |
| `js/store.js` | localStorage wrapper; every read is defensive. |
| `js/daily.js` | One puzzle per calendar day, chosen from the bank by a hash of the date. |
| `js/app.js` | DOM layer: rendering, pointer and keyboard input, autosave, modals. |
| `dev/` | Puzzle generator, rater, static server. Not loaded by the page. |

Difficulty is a clue band plus a technique gate — `expert` means the
human-technique rater could not finish it without a guess.

## Playing

| Keys | |
| --- | --- |
| `←↑→↓` / `j` `k` `l` | Move selection (drag across the board with a pointer) |
| `1`–`9` | Fill the selected cell — or re-arm the locked digit while the lock is on |
| `shift` + `1`–`9` | Clear every copy of that digit you placed |
| `backspace` `0` `delete` | Erase the value, then the notes |
| `n` | Pencil-note mode — digits toggle their corner mark |
| `shift` + `N` | Number lock — every cell you tap takes that digit (fill, or note in notes mode) |
| `u` / `r` | Undo / redo |
| `h` | Hint (3 per game) |
| `p` / `space` | Pause (also pauses when the tab is hidden) |
| `x` | New puzzle · `t` theme · `?` shortcuts |

Game state, theme, difficulty, puzzle cursor and best times live in
`localStorage` under `sudoku.v1.*`. A game resumes **paused**, so the clock never
runs while the tab is closed.

## Behaviour worth knowing

- **Winning requires matching the solution**, not merely filling the grid: a
  complete but wrong board is not a win.
- **Every digit has its own hue**, in the pad, in a filled square and in a pencil
  note: light and dark themes carry separate `--d1`–`--d9` values, each tuned to
  clear 4.5:1 on every background it can land on. Givens keep the same hue and are
  set apart by weight instead; a wrong cell trades its hue for the error colour.
- **Each pad key counts down**: the corner badge is how many squares that digit
  still needs, so the near-finished digits are visible without scanning the board.
  A digit with all nine placed dims to `0`, keeping its hue — that is the row the
  player is reading. Screen readers get the same count in the key's label.
- **Mistakes count distinct wrong fills** against the solution. Undo restores the
  board but not the mistake counter or the hint budget.
- **In notes mode a digit toggles its own mark**: tap `7` to write the candidate,
  tap `7` again to remove it, leaving the other marks in that cell alone. Notes never
  live in a filled cell, and placing a digit prunes it from every peer's notes.
- **Number lock** (`shift`+`N`, or the Lock tool) makes the board answer to one digit:
  arm it on the pad, then tap cells. With notes off each tap **fills** that digit (re-tapping
  a cell that holds it changes nothing); with notes on each tap toggles that one candidate.
  Switching the armed digit is another pad tap, and a locked pad never fills the cell you
  pressed — only the cells you tap. Notes mode and the lock are independent toggles, so `n`
  switches a locked board between filling and marking. The armed digit lights up every
  copy of itself on the board, and releasing the lock also clears the selected cell, so
  the next digit you type lands nowhere instead of a cell you used for stamping.
- **Pausing freezes the board**: input, erase, hints and undo/redo are all
  rejected behind the veil.
- `tests/puzzles.test.js` proves every shipped puzzle has exactly one solution,
  that the tiers really get harder, and that every puzzle rates to the technique
  gate its tier declares, so a regenerated bank cannot quietly drift.
