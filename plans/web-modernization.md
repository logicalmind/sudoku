# Modern web platform modernization (legacy scan → prioritized list → P0+P1)

## Context

Vanilla HTML/CSS/JS, no build step, so the platform usage froze wherever it was
convenient when each file was written. The ask: run a **legacy-scan**, pull the
matching Modern Web Platform guides, and produce a **prioritized list of CSS,
HTML and JS patterns to modernize without breaking browser compatibility**.

Method (read-only): `npx modern-web-guidance legacy-scan . --json` → 2 findings
(52 rules / 38 guides ≈ 20 % corpus coverage), each checked against its
`keepWhen`/`dropWhen` rubric; 20 guides retrieved (`dialog`, `dark-mode`,
`dark-mode-toggle`, `light-dismiss-a-dialog`, `prevent-page-scroll-under-modal-dialog`,
`motion`, `performance`, `accessibility`, `color`, `browser-ui-theming`,
`form-factor-adaptation`, `respect-os-text-scale`, `accessible-generated-content`,
`interest-triggered-tooltips`, `animate-to-from-top-layer`, `html`, `css`, `js`,
`same-document-transitions`); then a hand audit of `index.html`,
`css/styles.css`, `js/app.js` against those guides.

The repo is unusually clean: `replaceChildren()`, `color-mix()`, `aspect-ratio`,
`dvh`, `clamp()`, `:focus-visible`, `touch-action`, WAAPI `animate?.()`, typed-array
grids, no `innerHTML`, no inline handlers, semantic landmarks, `aria-hidden`
decorative SVG. The legacy surface sits in **overlays, theming, sizing units and
input affordances** — not in game logic. `engine.js`, `game.js`, `store.js`,
`daily.js` need no platform work; work lands in `index.html`, `css/styles.css`,
`js/app.js`.

## Decisions locked (from the user)

1. **Compat policy:** adopt Baseline **widely available (WA)** features
   unconditionally; use Newly available (NA) / Limited availability (LA) features
   only where absence **degrades silently**. No prescribed-fallback code.
2. **Zero dependencies:** no polyfills, no CDN imports. Guide snippets only.
3. **Theme rework:** full guide behaviour **and** CSS mechanics (meta sync, stop
   pinning on first visit, un-store when it matches the OS, `matchMedia` `change`).
4. **Scope of implementation: P0 + P1.** P2 stays as the documented backlog.

## Scan results (verified)

| Finding | Verdict |
| --- | --- |
| `index.html:15` — theme override in `localStorage` + `dataset.theme`, `<meta name="color-scheme">` never synced | **KEEP.** `<meta name="color-scheme" content="light dark">` (`index.html:9`) is static, so native scrollbars/form controls/`accent-color` stay light while the page is dark. Fixed by P1-1. |
| `js/app.js:610` — `if (key === 'Enter')` in a global `window` keydown | **DROP** as a finding (rubric: global hotkey handler for non-text-input UI, not a form submit). It also disappears for free with P0-1: the win dialog's focused button is activated by native Enter, which is IME-safe. |

## Prioritized list

Compat tags from the guides: **WA** widely available · **NA** newly available ·
**LA** limited availability. Under the locked policy, `NA`/`LA` appear only as
silent enhancement.

### P0 — accessibility & correctness gaps (implement)

1. **Hand-rolled overlays → native `<dialog>`**
   `index.html:128-171`, `css/styles.css:522-560`, `js/app.js:595-760, 745-750` ·
   `dialog` + `html` §4 · **WA**
   Delete `role="dialog"`, `aria-modal`, `hidden` toggling, the
   backdrop-click close listener, the `Escape`/`?` modal branch in the global
   keydown, `el.winNew.focus()` and the "modal beats board" focus dance. Native
   gives the top layer, focus trap, page `inert`, `::backdrop`, `Esc`, **the
   mobile back gesture**, focus return to the invoker, and `<form
   method="dialog">` for both close buttons. Add `closedby="any"` (**LA**,
   Safari silently keeps Esc + Close), and the guide-mandatory scroll pair
   `dialog:modal { overscroll-behavior: contain }` /
   `dialog::backdrop { overflow: hidden; overscroll-behavior: contain }`
   (`prevent-page-scroll-under-modal-dialog`) instead of `body { overflow: hidden }`.
2. **No Forced Colors Mode support** — whole of `css/styles.css` · `color` · **WA**
   FCM drops `box-shadow`, gradients and `backdrop-filter`, which is exactly how
   this UI paints state: selection ring (`inset 0 0 0 2px var(--accent)`),
   same-digit ring, `.pad-digit`/`.tool` bevels, `.board-veil`, `.modal` scrim.
   Add `@media (forced-colors: active)` that restates selected / peer / wrong /
   locked / given with `outline` + `border` and system keywords (`Highlight`,
   `CanvasText`, `GrayText`, `Canvas`), and re-adds borders where a shadow carried
   the boundary. No `forced-color-adjust: none` except the `--d1`–`--d9` digit
   colours, where hue carries meaning.
3. **`viewport-fit=cover` with zero safe-area padding** — `index.html:5`,
   `css/styles.css:96-110, 118-127, 528` · `form-factor-adaptation` · **WA**
   `.topbar` is edge-anchored and `.modal-card`/`.stage` padding is fixed, so the
   clock, theme button and modal card can sit under a notch or home indicator.
   `padding: max(0.75rem, env(safe-area-inset-top, 0px)) …` on `.topbar`/`.stage`,
   safe-area-aware padding on `.modal-card`, plus `scroll-padding-block-end` on
   the scroll container so a focused cell clears the fixed chrome (WCAG 2.4.11).
4. **Touch targets under 24 CSS px** — `.pad-digit` (`:378`), `.tool` (`:478`),
   `.diff-btn` (`:196`), `.icon-btn` (`:135`) · `accessibility` (SC 2.5.8) +
   `form-factor-adaptation` · **WA**
   At 320 px the nine digit keys are ≈27×38 px and the seven tools ≈35 px. Adopt
   `--target-size: 24px` with `@media (pointer: coarse) { --target-size: 44px }`
   and `min-inline-size`/`min-block-size`; let `.toolrow`/`.pad` wrap or shrink
   gaps instead of clipping; keep the `.pad-digit` `aspect-ratio` as a preference,
   not a constraint.
5. **Pause veil does not contain interaction** — `index.html:50-54`,
   `js/app.js:455-465` · `accessibility`, `html` §6 · **WA**
   The veil is a plain absolutely-positioned `div`, so `Tab` still walks all 81
   cells and the tool row behind it while paused. Toggle `inert` on
   `.difficulty-bar` and `.controls` (and un-hide it in every resume path
   including `boot()` restoring a paused save). Chosen over `popover="manual"`
   (**NA**) per the compat policy.
6. **Non-visual state changes are never announced** — status bar markup,
   `js/app.js:167-224` · `accessibility` §8 (SC 4.1.3) · **WA**
   Mistakes, hint budget, "number lock armed with 7", "new best time" are colour
   and label changes only. Add **one** `role="status"` polite live region (the
   clock keeps `aria-live="off"`) fed from `render()` on transitions only — the
   guide warns against noisy/competing regions and against putting a live region
   inside `inert` or dialog-hidden DOM.

### P1 — theming, text scaling, adaptivity, motion (implement)

1. **Theme override: sync the platform, stop hijacking the OS default**
   `js/app.js:83-93, 685-690`, `index.html:9-19`, `css/styles.css:5-6`,
   `js/store.js:77-83` · `dark-mode-toggle` + `dark-mode` · **WA** (this is the
   kept scan finding)
   - Inline script and `applyTheme()` both write
     `document.querySelector('meta[name=color-scheme]').content` as
     `light dark` | `light` | `dark`, and set `color-scheme: light`/`dark` on
     `html[data-theme=…]` so the cascade follows the override (no `:has()`
     meta-mapping needed once `color-scheme` is set per theme directly).
   - **Stop persisting on first load:** `applyTheme(store.getTheme() ?? …)`
     currently pins every first-visit user, so the site never follows the OS
     again. Boot applies without storing; the toggle stores only when the target
     differs from the system preference, and calls a new `store.clearTheme()`
     (`remove()`, no new key) when it matches — absent value = follow OS, matching
     `store.getTheme() === null` semantics already tested.
   - Handle `matchMedia('(prefers-color-scheme: dark)')` `change` (guide
     MANDATORY: a `.matches` read must have a `change` handler) and re-apply when
     the user has no explicit override.
   - **`light-dark()` collapse deliberately deferred:** replacing the two
     `[data-theme]` token blocks (`css/styles.css:14-88`) with `light-dark()` is
     `NA`, and unsupported browsers resolve the token to guaranteed-invalid — a
     broken page, not silent degradation. Both blocks stay (they *are* the
     fallback); re-visit when `light-dark()` reaches WA.
2. **Opt into OS text scaling; go font-relative on type** — `index.html` head,
   `css/styles.css:103-104` + every `font-size`/`clamp()` ·
   `respect-os-text-scale` · `<meta name="text-scale">` **LA**, rest **WA**
   Add `<meta name="text-scale" content="scale">`, delete
   `-webkit-text-size-adjust: 100%` (it explicitly defeats inflation/independent
   zoom, and must not coexist with the opt-in), and convert type to relative
   units: `font: 15px/1.45 …` → `font: 0.9375rem/1.45 system-ui, sans-serif`
   (the `-apple-system, "Segoe UI", Roboto` chain is dead weight next to
   `system-ui`), every `px` font-size → `rem`, and viewport-only fluids →
   font-relative floors: `clamp(17px, 4.6vw, 25px)` →
   `clamp(1.05rem, 0.9rem + 1.6vw, 1.6rem)` (max ≤ 2.5× min). Keep the root font
   size untouched (guide: never set `html { font-size }` with the opt-in).
   Convert the `560px`/`420px` breakpoints to `em`-based queries so they track
   text size. Verify the `.cell` digits and `.pad-digit::after` tally don't
   overflow at 200 % scale (see Risks).
3. **Container queries for the component breakpoints** —
   `css/styles.css:562-571` · `form-factor-adaptation`, `size-aware-styling` · **WA**
   `.tool span` hiding and `.diff-btn` flexing key off the *viewport*, but both
   components live inside `.stage { max-width: 560px }`, so they fire late and
   mis-render whenever the stage is narrower than the viewport. Declare
   `container-type: inline-size` on `.controls` and `.difficulty-bar`, use
   `@container` (+ `cqi`) inside, and keep media queries only for what a container
   cannot know (`pointer: coarse`, `prefers-*`).
4. **Reduced motion: stop cancelling the world globally** —
   `css/styles.css:573-575` · `motion`, `css` (no global resets) · **WA**
   Replace `* { animation: none !important; transition: none !important }` with
   per-animation `@media (prefers-reduced-motion: no-preference)` around
   `.cell.is-flash`, the pad/tool press transforms and the veil fade, so
   colour-only transitions (`background-color` on hover, `border-color`) survive
   for people who only asked to reduce motion.
5. **Error flash via WAAPI instead of a racing timer** — `js/app.js:158-161`,
   `css/styles.css:297-306` · `motion`, `performance` (timers over state hacks) · **WA**
   The 420 ms `setTimeout` races the 460 ms `flashUntil` window and re-adding the
   class mid-animation is a no-op. Use `button.animate(…, { duration: 420 })`
   (the idiom already at `js/app.js:440`) or `animationend` via
   `event.animation`, and keep the reduced-motion no-op.
6. **Drop `beforeunload` to keep the page bfcache-able** — `js/app.js:813-819` ·
   `performance` · **WA**
   `visibilitychange` + `pagehide` already flush every save; a `beforeunload`
   listener is the classic bfcache blocker, which currently forces a full
   `boot()` re-parse on back-navigation instead of a resume.

### P2 — backlog, deferred by the scope decision (documented, not implemented)

1. `interestfor` + `popover="hint"` tooltips replacing the seven `title=`
   attributes (`index.html:27-121`, `js/app.js:190-219`; `html` §5 forbids
   `title` tooltips) — **NA/LA**, and the guide's fallback is an npm polyfill, so
   it also fails the zero-dep rule today.
2. Top-layer enter/exit animation for the new dialogs: `@starting-style` +
   `transition-behavior: allow-discrete` + `overlay` (`animate-to-from-top-layer`)
   — **NA**.
3. `.pad-digit::after { content: attr(data-remaining) }` →
   `content: attr(data-remaining) / ""` (`accessible-generated-content`) — **NA**,
   currently mirrored in the `aria-label` (`js/app.js:189`) so meaning is not lost.
4. Cascade hygiene (`css`): `@layer reset, base, components`;
   `* { box-sizing }` (`:90`) and `[hidden] { display: none !important }` (`:10-12`)
   → `:where(*, ::before, ::after)` (the `!important` only exists to beat
   `.modal`/`.board-veil` display values, which P0-1 removes);
   `.pad-digit:hover`/`.tool:hover` → `:hover:not(:disabled)` instead of relying
   on source order beating `[disabled]`; `accent-color`, `::selection`,
   `scrollbar-color: light-dark(…)` for the scrollable `.difficulty-bar`
   (`browser-ui-theming`, never `scrollbar-width: thin`).
5. Logical properties (`css` §1): `margin-left: auto` (`:210`),
   `border-right`/`border-bottom` (`:251-253`), `right`/`bottom` (`:398`),
   `text-align: left` — flip for RTL where the guide's "would I want this to
   flip?" test passes; keep the 3×3 block separators physical.
6. `details::details-content` animation for the best-times disclosure,
   `text-wrap: pretty` on `.hintline`/`p`, `corner-shape: squircle` as pure garnish.

## Deliberately not doing

- `content-visibility: auto` on `.best-board` — `performance` forbids it on
  one-screen pages.
- `scheduler.yield()`/task splitting — `render()` writes 81 cells from typed
  arrays, far under the long-task threshold.
- Invoker commands (`command="show-modal"`) + `invokers-polyfill` — `dialog`
  allows either; `showModal()` keeps the zero-dep rule.
- `structuredClone`, `Object.groupBy`, `AbortSignal.any`, `URLSearchParams`
  (`js`) — no call sites.
- `<meta name="theme-color">`, web components, Storage Buckets — nothing in the
  guide catalogue backs them, so they stay out of a guide-grounded plan.
- `light-dark()` token collapse — see P1-1 rationale.

## Implementation steps (P0 + P1, one commit per item)

- [x] `index.html` + `css/styles.css` + `js/app.js`: `#winModal`/`#helpModal` →
      `<dialog closedby="any" aria-labelledby=…>`; `showModal()`/`close()` +
      `close` event; `<form method="dialog">` close buttons; `::backdrop` scrim;
      `dialog:modal`/`::backdrop` `overscroll-behavior`; delete Esc/backdrop/focus
      JS and the `[hidden]` modal CSS. Keep `?`/`Esc` routed through
      `dialog.open`.
- [x] `css/styles.css`: `@media (forced-colors: active)` state block.
- [x] `css/styles.css`: `env(safe-area-inset-*)` padding on `.topbar`, `.stage`,
      `.modal-card`; `scroll-padding-block-end` on the scrolling ancestor.
- [x] `css/styles.css`: `--target-size` + `pointer: coarse` bump for `.pad-digit`,
      `.tool`, `.diff-btn`, `.icon-btn`; wrapping fallbacks on `.pad`/`.toolrow`.
- [x] `js/app.js` + `index.html`: `inert` on `.difficulty-bar`/`.controls` while
      paused, cleared in `setPaused`, `boot()` and every new-puzzle path.
- [x] `index.html` + `js/app.js`: one `role="status"` live region; announce
      mistake/hint/lock/new-best transitions from `render()` without re-announcing
      the clock.
- [x] `index.html` + `js/app.js` + `js/store.js`: meta/`color-scheme` sync, no
      store-on-boot, `store.clearTheme()` + `remove()` support, un-store when the
      toggle matches the OS, `matchMedia` `change` listener.
- [x] `AGENTS.md`: record the compat policy; correct the theme row
      (`sudoku.v1.theme` absent = follow OS) and the `css/styles.css` boundary
      wording.
- [x] `tests/store.test.js`: cover `clearTheme()` → `getTheme() === null` and the
      corrupt-value path unchanged; `npm test` green.
- [ ] `index.html` + `css/styles.css`: `<meta name="text-scale" content="scale">`;
      drop `-webkit-text-size-adjust`; px → rem type; font-relative `clamp()`
      floors; px → `em` breakpoints.
- [ ] `css/styles.css`: `container-type: inline-size` + `@container` for
      `.tool span` and `.diff-btn`.
- [ ] `css/styles.css`: reduced-motion opt-in per animation; delete the global
      `!important` reset.
- [ ] `js/app.js`: WAAPI error flash; `js/app.js`: remove `beforeunload`.
- [ ] Re-run `npx modern-web-guidance legacy-scan .` and confirm the
      `dark-mode-toggle` finding is gone.

## Verification

- `npm test` after every step (76 tests today); targeted
  `node --test-name-pattern="theme" --test "tests/*.test.js"`.
- `npm run serve` manual matrix (`http://localhost:8173/`):
  - dialogs: `?` opens help, `Esc` closes both, `Enter` on the focused win-modal
    button starts the next puzzle, focus returns to the invoker, `Tab` cannot
    reach the board, scroll over the scrim does not move the page, back gesture
    closes on mobile.
  - theme: fresh profile follows the OS; toggling persists; toggling back to the
    OS value clears `sudoku.v1.theme` (DevTools → Application); OS light↔dark
    switch while the tab is open and unpinned re-themes; second tab adopts the
    theme on reload; native scrollbar/form controls match in both themes.
  - contrast: `--d1`–`--d9` still 4.5:1 on board, shade, peer, same-digit,
    selected, error surfaces in **both** themes (AGENTS.md rule).
  - Forced Colors Mode: DevTools → Rendering → Emulate `forced-colors: active`;
    selected / peer / wrong / given / locked all legible without colour alone.
  - sizing: 320 px viewport, 200 % text scale, OS text scale on, and
    `prefers-reduced-motion: reduce`; no 2-D scrolling, no clipped tally badge,
    digits stay inside their cells; tool labels hide via container query when the
    *stage* is narrow even on a wide viewport.
  - touch targets measured ≥ 24 px (≥ 44 px under `pointer: coarse`).
- Persistence: background the tab mid-game on iOS-like conditions, kill and
  return → board and clock restored; DevTools Back/forward-cache diagnostic
  reports the page eligible after removing `beforeunload`.
- Playwright smoke is optional and stays in `dev/` (never shipped); `npm test`
  remains the gate, since no test imports `js/app.js`.

## Risks / watch-outs

- **rem conversion vs the fixed-aspect board.** `.cell` digits use a
  viewport-only `clamp()` today; a `rem` floor grows digits under text scale
  while cells grow only with the viewport. Mitigate with a mixed
  `clamp(…, rem + vw, …)` and verify at 200 % / 320 px; the `.pad-digit::after`
  tally must not overlap the digit.
- **Theme semantics change is user-visible.** Users pinned by the old
  first-load write keep their theme (value still stored); only new visitors
  inherit the OS. Called out in AGENTS.md and PROGRESS.md.
- **`role="status"` noise.** One region, transition-only messages, never the
  clock — otherwise screen readers get a firehose on every keystroke.
- **No DOM-level test harness.** Everything except `store.js` is verified
  manually; keep each item a separate commit so a single behaviour can be
  reverted.
