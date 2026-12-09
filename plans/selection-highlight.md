# Selection highlight: inset dotted line, no peer shadow

## Context

Selecting a cell paints a unit "shadow" over its row, column and box
(`.cell.in-peer { background: var(--peer) }`, css/styles.css:343), an
`--accent-soft` tint + solid inset ring on the selected cell (:344) and an
`--same` tint + 1px inset ring on same-digit cells (:364-367). The shadow goes:
selection becomes a slightly inset **dotted outline**, and same-digit marking
stays as a dotted outline in the digit's hue that — new — also lights **empty
cells whose pencil notes hold the lit digit** (app.js matches filled cells only).

## Approach

Delete the peer concept from the *view* only (CSS rules + the `in-peer` toggle)
and swap both tints for `outline` + `outline-offset: -2px`: a negative offset
pulls the ring inside the border box without touching layout, and Forced Colors
Mode keeps outlines while it strips box-shadow. The colour is pinned per digit
with explicit `outline-color`, not `currentColor`: the hue sits on the child span,
so the cell's own colour is `--fg` and a notes-only cell has no value span at all.
`js/engine.js` does not change — `PEERS` still backs notes pruning and conflicts.

## Locked contracts (both workers build against these verbatim)

**Class names.** `is-selected` and `is-same-digit` stay; `in-peer` is deleted
everywhere (CSS rule, `js/app.js` toggle, forced-colors restatement). No new
classes or data attributes.

**Tokens.** `--peer` (:49 light, :87 dark) and `--same` (:50, :89 — take the
`held below every --dN's 4.5:1 floor` comment at :88 with it) are deleted from
**both** theme blocks. `--accent` and `--d1`..`--d9` are reused as-is;
`--accent-soft` stays (still used at ~493 and ~530).

**CSS.** Literal, replacing lines 343-344 and 364-367 in place:

    /* the selected cell is normally the focused cell too, so this dotted ring IS
       its focus indicator: (0,2,0) beats the bare `:focus-visible` rule's (0,1,0)
       whatever the source order. No background — the cell keeps its own surface. */
    .cell.is-selected { outline: 2px dotted var(--accent); outline-offset: -2px; }

    /* same-digit trades its tint for a dotted ring, hue pinned per digit: (0,3,0)
       beats the base rule and both focus rules, so source order never matters. A
       notes-only match has no hue to borrow and falls back to --accent — still
       unambiguous, as a lit digit from a selection means the selected cell
       itself shows that value. */
    .cell.is-same-digit { outline: 2px dotted var(--accent); outline-offset: -2px; }
    .cell.is-same-digit[data-value='1'] { outline-color: var(--d1); }
    .cell.is-same-digit[data-value='2'] { outline-color: var(--d2); }
    .cell.is-same-digit[data-value='3'] { outline-color: var(--d3); }
    .cell.is-same-digit[data-value='4'] { outline-color: var(--d4); }
    .cell.is-same-digit[data-value='5'] { outline-color: var(--d5); }
    .cell.is-same-digit[data-value='6'] { outline-color: var(--d6); }
    .cell.is-same-digit[data-value='7'] { outline-color: var(--d7); }
    .cell.is-same-digit[data-value='8'] { outline-color: var(--d8); }
    .cell.is-same-digit[data-value='9'] { outline-color: var(--d9); }
    /* focus stays visible on every focused cell that is NOT selected: (0,3,0)
       outranks both state rules. Lines 624-625 stay untouched, and the selected
       cell needs no such rule — `!isSel` makes the two states mutually exclusive. */
    .cell.is-same-digit:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }

Neither state keeps `!important`, `background` or `box-shadow`. **Forced colors
(:627-646):** delete only
`.cell.in-peer { outline: 1px solid GrayText; outline-offset: -1px; }` (:634);
keep the `.cell.is-selected` / `.cell.is-same-digit` restatements (:632-633) as-is.

**JS (`js/app.js`).** Delete `const isPeer = ...` (:202) + the `in-peer` toggle
(:208). The predicate becomes exactly (reordering fine, semantics locked):

    const sameDigit = litDigit !== EMPTY && !isSel &&
      (value === litDigit || (value === EMPTY && (game.notesAt(i) & (1 << litDigit)) !== 0));

`:202` is `PEERS`' only use in app.js → drop it from the line-4 import (`CELLS, EMPTY, formatTime, rowOf, colOf, cellIndex, SIZE` remain).

## Files to modify

| File | Owner | Work |
| --- | --- | --- |
| `css/styles.css` | **Task A — worker-64** | both state rules, `in-peer` deletion, `--peer`/`--same` out of both themes, focus ordering, forced-colors line, comments |
| `js/app.js` | **Task B — worker-128** | drop `isPeer`/`in-peer`, notes-aware `sameDigit`, prune `PEERS` import |

Strictly disjoint — neither task edits the other's file, so the branches merge in
any order. Comments for Task A: :29 lists `peer, same-digit, selected` as surfaces
behind a hue though only board/shade/error paint a background now; :319-320
credits those tints with overriding the box shade when only `.cell.is-wrong`
still does; :627-629 says box-shadow paints selection and the same-digit ring.

## Reuse

`--accent` for the selection ring, `--d1`..`--d9` for same-digit rings, the
`[data-value='N']` hook `render()` writes, the forced-colors outline pattern at
:632-633, and `game.notesAt(i)` (bit d set = digit d noted).

## Steps

Task A — `worker-64`, owns `css/styles.css` only:
- [x] A1. Replace :343-344 and :364-367 with the locked rules; add the `.cell.is-same-digit:focus-visible` solid-ring rule, leave :624-625 untouched.
- [x] A2. Delete `--peer` / `--same` from both theme blocks (:49-50, :87-89); keep `--accent-soft`.
- [x] A3. Delete only the `.cell.in-peer` line (:634) in the forced-colors block, and fix the comments at :29, :319-320, :627-629.
- [x] A4. `npm test` green, greps clean, manual + Forced Colors pass in both themes, commit on branch.

Task B — `worker-128`, owns `js/app.js` only:
- [x] B1. Delete the `isPeer` line (:202) and the `in-peer` toggle (:208).
- [x] B2. Rewrite `sameDigit` to the locked notes-aware expression; keep the `!isSel` guard and refresh its comment to say *why* notes count.
- [x] B3. Drop `PEERS` from the line-4 import once nothing else uses it.
- [x] B4. `npm test` green, manual pass, commit on branch.

Integration: merge A and B (order irrelevant), then `npm test` once on the integration branch and repeat the board check with both changes live.

## Verification

- `npm test` → `tests 77 / pass 77 / fail 0` on each branch and after merge (no DOM harness exists for `app.js`, so the class toggles and the notes-aware match get no unit coverage — standing backlog item).
- Both empty: `grep -rn "in-peer\|--peer\|--same" css js index.html`; `grep -n PEERS js/app.js`.
- `npm run serve` → http://localhost:8173/, in **both** themes:
  - select a filled 7 → that cell alone shows a dotted inset line, no tint, no row/column/box shadow anywhere;
  - every other filled 7 **and** every empty cell noting 7 gets a dotted outline — filled in `--d7`, notes-only in the accent fallback;
  - select an empty cell with notes → nothing lights (`litDigit` is EMPTY unless a lock is armed);
  - Tab/arrows to an unselected cell → solid `:focus-visible` ring, including on a same-digit match; shade boxes still read, `.cell.is-wrong` keeps its tint;
  - DevTools → Emulate forced colors: selected = solid `Highlight`, same-digit = dotted `Highlight`, no `GrayText` peer outline, focus visible;
  - console clean, and add/erase a note to watch the highlight follow it.
