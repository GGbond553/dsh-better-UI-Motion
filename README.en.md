# dsh-better-UI&Motion

<p align="center">
  <img src="https://raw.githubusercontent.com/GGbond553/dsh-better-UI-Motion/main/assets/icon-256.png" width="84" height="84" alt="dsh-better-UI&Motion icon">
</p>

<h3 align="center">A motion + glass layer for DeepSeek Harness</h3>

<p align="center">
  Smooth animations for messages, replies, sending, collapsible sections, menus and controls · a translucent glass composer and question bubbles · zero dependencies · one file · switchable per surface
</p>

<p align="center">
  <a href="https://github.com/GGbond553/dsh-better-UI-Motion/releases/latest"><img src="https://img.shields.io/github/v/release/GGbond553/dsh-better-UI-Motion?label=release&color=4D6BFE" alt="release"></a>
  <img src="https://img.shields.io/badge/DSH-0.3.x%20%7C%200.4.x-4D6BFE" alt="DSH 0.3.x | 0.4.x">
  <img src="https://img.shields.io/github/license/GGbond553/dsh-better-UI-Motion?color=4D6BFE" alt="license">
  <a href="https://github.com/GGbond553/dsh-better-UI-Motion/stargazers"><img src="https://img.shields.io/github/stars/GGbond553/dsh-better-UI-Motion?color=4D6BFE" alt="stars"></a>
</p>

<p align="center">
  <a href="README.md">中文</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://github.com/GGbond553/dsh-better-UI-Motion/issues">Issues</a> ·
  <a href="https://github.com/GGbond553/dsh-better-UI-Motion">Star the repo</a>
</p>

**A motion layer that makes DeepSeek Harness feel alive.**

This is for people who build agent tools and care how the tool *feels*, not just what it does:
how an answer grows into place, how a menu arrives, how a send finishes. The plugin does not
reskin the app, change models, or touch conversation data. It replaces hard cuts with eased
transitions that have direction, rhythm and a settled end state.

> **Motion is the point.** The frosted composer, question bubbles and light rim are part of the
> package, but they are the surface, not the feature. The work went into the movement described below.

## Real UI screenshots

These are raw **1600×1000 PNG captures** from an isolated, real DSH Web 0.3.0-rc.4 instance with this plugin installed — not mockups or recreated HTML. The marketplace still set is independent of the promo video; see [the market gallery](assets/market/README.md) for both themes, menus and settings panels.

| Dark · completed reply with question-bubble glass and action row | Light · tinted bubble and list typography after a streamed reply |
|---|---|
| <img src="assets/market/03-conversation-dark-complete.png" alt="Real DSH Web dark conversation with a completed answer and glass question bubble"> | <img src="assets/market/06-conversation-light-complete.png" alt="Real DSH Web light conversation with a completed list answer and tinted glass question bubble"> |
| **Motion settings · per-surface switches and glass controls** | **Real model menu · selected entry and nested list** |
| <img src="assets/market/10-plugin-settings-advanced-dark.png" alt="The plugin's 动效&UI settings on the real DSH settings dialog, advanced motion and glass controls expanded"> | <img src="assets/market/07-model-menu-root-dark.png" alt="Real DSH Web model selector root menu with model, reasoning level and team options"> |

A still captures one honest state. Growth, damped follow and spring settling need the running plugin or a real recording to be seen.

## The 30-second version

If any line below sounds familiar, this plugin is for you:

| What you see | What happens here |
|---|---|
| New rows or old content jump when a send or reasoning starts | Live rows keep natural layout; only compositor offset or a per-row clip moves, with no per-frame relayout |
| The viewport stutters while the model writes | Every hard jump of the host's follow becomes a **visual glide**; following never stops mid-answer |
| A send shoves the transcript by 20–40px | Every pixel the composer gives back is paid by a placeholder, so the **content height never changes** |
| Sending from history teleports you to the bottom | **Viewport on send**: glide to the bottom / stay where I am / jump, your choice |
| Process groups and tool cards snap open and shut | Height opens over 340ms and closes over 260ms, one shared curve |
| Menus, dropdowns and dialogs cut instead of arriving | 200–260ms entrances, 150ms cloned exits |
| It works, but it looks like a static screenshot | One shared easing set plus a liquid-glass composer and question bubbles (switchable) |

It does **not** reskin the app, change models or touch conversation data; it only animates through
the contract the host publishes (`data-*` / `role`). No dependencies, no build step — `client.js`
is the whole thing.

---

## Contents

- [Real UI screenshots](#real-ui-screenshots)
- [The 30-second version](#the-30-second-version)
- [What changes](#what-changes)
- [The motion, in detail](#the-motion-in-detail)
- [Why it feels smooth](#why-it-feels-smooth)
- [Install](#install)
- [Settings](#settings)
- [Question-bubble glass material](#question-bubble-glass-material)
- [Tuning and turning it off](#tuning-and-turning-it-off)
- [Performance](#performance)
- [Compatibility and fallback](#compatibility-and-fallback)
- [Known limits](#known-limits)
- [FAQ](#faq)
- [How it is verified](#how-it-is-verified)
- [Feedback and contributions](#feedback-and-contributions)
- [Development](#development)
- [License](#license)

---

## What changes

In one line: **new content enters smoothly; old content folds back.**

| Surface | Motion |
|---|---|
| Sending a message | The draft text slides out of the card on a curve, the card collapses exactly once, and the answer is revealed by compositor offset without moving old content |
| Expanding a process/tool/thinking group | Height opens over 340ms and closes over 260ms instead of snapping |
| Menus, dialogs, tooltips | Lift/scale in without a fade (a fade would kill glass blur); a 150ms clone fades out on close |
| Switching models | The label swaps with a 2.5px blur-and-rise, rows stagger in, the selection pops a check |
| Any control | Hover, focus, press and state colours share one curve, with a small spring on press |
| Waiting for output | A breathing status row appears once the bubble is in place, and leaves when output starts |
| Switching sessions | The transcript lifts 240ms on the compositor (translate only, no whole-tree fade) |
| Returning to a running conversation | Detects the live turn, adopts its tail row and keeps following and growing it; history is not replayed |

CSS / WAAPI token durations follow the single motion-intensity setting. The main layout-clock
timelines (row growth, the send bridge and live follow) stay calibrated, a boundary the current
build makes explicit. Reducing system motion keeps the static appearance and drops decorative motion and
height-opening animations.

---

## The motion, in detail

All durations below are what the current build actually runs. Token-driven durations are multiplied
by `--dsm-scale` (0.25–2 in Settings); layout-clock timelines are calibrated individually, as noted
below and in §12.

### 1. Live rows: one natural layout, a compositor entrance — the signature effect

A live row is no longer given a JS height. The host lays it out once at its real content height; the plugin only decides how that row enters the viewport, on the compositor:

- **Height, margins and observers go back to layout.** The plugin never writes `height`, `max-height` or `margin-top`, does not advance a row height per frame, and does not watch `characterData` or poll `scrollHeight`. User bubbles, context rows, reasoning rows and answers are their final boxes on the first painted frame: no zero/12px pre-slice, no max-height clamp, no bottom fade mask and no 80ms re-measure.
- **At a followed tail, floor growth becomes additive compositor tracks.** Only when the reader is at the floor, the host is following (`data-chat-following-tail`) and the transcript can actually scroll, the ResizeObserver on the flow column and the scroll viewport turns every floor growth Δ into an **380ms** `translateY` track on the column (`cubic-bezier(0.22, 0.61, 0.36, 1)`, `composite: 'add'`). The host's scrollTop advance and this offset cancel on the first frame, so old rows stay put; tracks decay independently, and new growth appends tracks without cancelling or restarting a running one. A slow React commit therefore cannot freeze reveal motion already handed to the compositor. Hint open/close, composer collapse, reasoning-row arrival and streaming text all feed the same floor ledger; shrinks append nothing and stay with the shrink's own height animation.
- **Away from the tail, only the new row reveals in place.** When the reader has scrolled up, is mid-transcript or the content is shorter than the viewport, the column is not translated at all. A new row (or block card) reveals top-to-bottom inside its final box with a **320ms** `clip-path: inset(0 0 100% 0) → inset(0 0 0 0)`. Rows above and the scroll position do not move; content below does not jump a frame and then make room.
- **Only compositor properties are written.** Followed growth uses additive `transform`; the off-tail path uses `clip-path`. A temporary `will-change: transform` lives on the flow column only while tracks run and is removed when the last track ends, a gesture takes over, the session changes or the controller disposes. There is no per-frame JS loop and no per-frame layout read/write. Engines without WAAPI/additive compositing simply keep natural layout.
- **Live turns only.** History loads, paging up and returning to an old session never replay an entrance; a 4-second tail window after a turn lets trailing cards use the same reveal. Rows keep only a 220ms horizontal 6px settle (translate only; no scale or fade that would break glass).
- **Measured in the real isolated Web page (77-turn transcript, >300 rows):** at a followed tail, the first scroll advance Δ=80px and the 80px column offset appear on the same painted frame while old rows stay put; later growth adds 16px/40px tracks, peaking at 15 concurrent tracks. Sending while scrolled up puts **no transform on the column**, shifts old rows by 0px and lets the host glide to the tail. Scrolling up during streaming and waiting for the answer row: old rows move by a maximum of **0px per frame**, column transform stays `none`. Per-frame `max-height`/`margin-top` writes are **0**. Row style writes over a turn dropped from **244 writes across 38 timestamps lasting up to 9.2s** in the previous release to **96 writes in one 22ms batch** (only the one-off lazy `contain-intrinsic-size` seed), with no per-frame row writes.

### 2. Disclosures that ease

Process groups, tool cards, reasoning cards, context-injection rows and the whole-turn header:
**open 340ms, close 260ms**, with content fading to 0.3 instead of vanishing.

- The whole-turn fold separates read and write phases: measure every row's height, top margin and
  opacity first, then write them together.
- Before the close animation finishes it re-checks `aria-expanded`; reopening mid-flight will not
  hide the content.
- Height differences below 1.5px are applied instantly, so no invisible animation runs.
- Disclosure targets are the real laid-out roots (the context-row slot wrapper is
  `display:contents`), and keyboard Enter/Space drives the same timeline as the mouse.
- **Turning/waking trigger rows** (`[data-turn-trigger]`, such as “继续执行目标” /
  “Continuing goal” from goals, schedules or external events) expand over 340ms and
  collapse over 260ms from the header button or Enter/Space; closing keeps the body
  in a same-curve clipped overlay fading to 0.3 instead of vanishing in one frame.
- Tool/reasoning cards also close in **260ms**. When the host unmounts the body in the click
  commit, a clone of the open body becomes a clipped, fading overlay (to 0.3) on the same curve, so
  no empty box shrinks after the content has already vanished.
- Legacy model-retry `<details>` rows use the same curve; host-managed folds (including the
  current 0.3.0-rc.4 host's own disclosures) are left alone.

### 3. Sending is one timeline, not three animations

1. **Text lift (380ms):** the draft is cloned into a disposable `createSendGhost` controller and
   slides up out of the card on `cubic-bezier(0.42,0,1,1)` (ease-in: about 11% / 39% / 79% at
   100 / 200 / 300ms; a one-line clone clips out around 300ms, taller drafts a little later).
   After Enter the host performs several consecutive React commits; measured
   stalls span 100–350ms. The old 280ms fast-out curve clipped the clone out of the card by
   ~130ms, leaving a frozen composer until the bubble arrived. 380ms keeps the clone visibly in
   motion through that window and hands off to the bubble/collapse. As the card shrinks, the clone
   follows the card's top edge on `cubic-bezier(0.33,0.7,0.25,1)` instead of reading two rectangles
   per frame.
   The real editor is **never hidden with `visibility:hidden`** — that blurred the focused
   `contenteditable` to `body` and silently dropped anything typed right after Enter. Instead the
   card carries `data-dsm-send-ghost`, which makes only the draft glyphs and caret transparent and
   hides the host's `[data-composer-placeholder]`; focus, keyboard input and accessibility stay on
   the real editor. The first real input while the ghost is live (`keydown`, `beforeinput`,
   `compositionstart`, `input` or a pointer down inside the card) reclaims it immediately: the
   overlay and marker go away in the same task and the newly typed text is visible at once, while
   the collapse and reservation continue. A bare modifier key does not cancel the lift.
2. **Pin the card:** the input area is pinned at its pre-send height before commit, so the commit
   frame is never painted smaller.
3. **Wait for the draft to clear:** the host may clear the editor asynchronously. The plugin waits
   for the draft to actually become empty (800ms cap) before collapsing — this is the fix for the
   "input snaps" bug.
4. **One collapse (200ms), started after the commit is laid out.** The curve moved from the
   nearly-instant old `0.22,1,0.36,1` to the more evenly distributed `0.33,0.7,0.25,1`
   (about 18% / 39% / 59% / 86% at 16 / 33 / 50 / 100ms), so the host's post-commit stall no
   longer leaves the 200ms motion as a one-or-two-frame snap. The commit frame re-lays out the
   whole transcript (and on the first send of a session mounts the entire views subtree); a 200ms
   animation started inside it only gets two or three frames rendered. The pin holds the pre-send
   height, so waiting two frames is invisible.
5. **The spacer lives inside the seat, not above it.** The composer seat is the last flex item of the
   scroll content, its height is published as the host's inherited `--dsh-composer-height`, and the
   host observes it with two `ResizeObserver`s. Growing the spacer inside the seat keeps the seat's
   height constant for the whole animation, so that entire host chain — property recalc, transcript
   re-measure, scroll re-landing — stays quiet. The spacer moves out to the seat's parent in one step
   when the collapse settles, so the host pays exactly once.
   The reserved height is now the **whole card's** drop, measured in the same unpinned layout as
   the natural port height — not just the draft port's slice. When a commit removes non-draft rows
   such as an attachment strip (72px without resizing the port), the spacer continues from the
   height it already reserved and grows to the full card drop; the ghost wrapper follows the same
   total drop so the clone stays glued to the card's moving top edge.
6. **The send ends at the tail, and the send guarantees it.** When the reader was parked at the
   floor, the settlement puts the viewport on the floor *at that moment* (re-read every frame) on
   the same 420ms curve as the back-to-bottom button, so the new bubble is always fully visible.
   The reservation never touches the scroll position: the spacer already keeps the content height
   constant, and any "correction" of the host's follow reads to it as a reader gesture, so it stops
   following — which is exactly the "a slice of the bubble on a multi-line send, then no animation"
   bug.
7. **Gesture and motion-off boundaries.** Only a plain send from the editor itself, with no open
   choice popup and no live turn, enters the timeline; Ctrl/Cmd+Enter runs the same timeline,
   while Shift/Alt+Enter, IME confirmation and Enter on a focused non-editor control do not.
   The text clone copies the editor's computed box, padding, font, line-height and wrapping rules,
   and cancellation/dispose cancels the ghost. With motion or reduced-motion off, ordinary sends
   leave the instant collapse/follow to the host; **Stay where I am** remains a position policy
   with geometry only, paying its spacer back in the same commit the unstaged row lands. Queued
   and steered sends during a live turn are left to the host. Only a send the host accepts opens
   the live window; switching sessions ends the old ghost immediately, and a second gesture can
   never replace the active ghost's cleanup slot.

**Long-context and multi-line sends (refactored in 1.3.4):**

- **The stale `sendLazyBaseline` is gone.** In the previous release the fast path kept its `scrollHeight` baseline and `dsmSendQuick` flag from the previous send into the next one. On the next off-tail send the echo bubble measured all intervening transcript growth: the old code reproduced a **249px** downward snap of the whole old transcript on Enter, returning about 120ms later. The new ledger only reads the floor delta of the current layout; no cross-turn baseline exists.
- **No per-frame `max-height` playback on live rows.** The old `stageTick` wrote `max-height`, `margin-top` and a fade variable on bubble/context/process rows every animation frame and read `scrollHeight` to re-measure, driving whole-column relayout and the host's ResizeObserver/follow chain. 1.3.4 removes `stageTick`, `data-dsm-staged`, `data-dsm-reserve`, the per-row reserve ResizeObserver, the Reserve entrance and the `hintLayoutMotion` guard. A live row lays out naturally once and enters the viewport only through the compositor tracks in §1.
- **One translation owner for the column.** Additive tracks animate the flow column directly; the old JS follower is cleared and yields before reveal starts, and wheel, touch, session switch, hidden document and dispose all cancel through `resetGlide()`. Host follow scroll is not folded into a second reserve track, so the same distance is never compensated twice in one frame; hint collapse no longer needs a timed window to opt out of the follower.
- **The long-transcript fast layer stays.** Auto lazy rows still turn on only for long conversations (≥48 direct flow children) during a live send/turn. Real heights are seeded into `contain-intrinsic-size: auto <height>` before `content-visibility:auto` is enabled, so `scrollHeight` does not collapse; only those seeded rows join the layer and new tail rows keep real layout. Cleanup runs on disable, switch and dispose.
- **Multi-line sends** still leave the host to clear and collapse the composer. Composer height change, new bubble growth and hint height changes enter one floor ledger, so no snapshot from an older turn can miscalculate them and the 200ms composer animation no longer races a second viewport compensation.
- **Test scope:** isolated real DSH Web compatible runtime, 1440×960 viewport (144Hz display), 77-turn fixture; `pageerror` 0; full static suite passes. The host's own React commit still contains 60–100ms main-thread tasks (with all plugin motion off too); every new reveal animation runs on the compositor instead of adding per-frame layout on top.

### 4. A composer that responds

- Typing eases **only draft-driven growth** (200ms). Attachments, notices and toolbar wrapping
  grow the card without squashing the draft port; continued typing retargets from the live
  height, deleting cancels/releases to the host's natural layout, and the card's own animation
  deliveries can no longer cancel or restart the animation. Shrinks are left to the host.
- Height has exactly one owner at a time: send and typing are mutually exclusive.
- A 6px draft scrollbar appears only when content exceeds the cap, with a 4px hysteresis and a
  120ms throttle for the high-frequency `input` event; its visibility is re-synced when a height
  animation finishes.
- Switching to an approval card grows the seat upward over 220ms; shrinking only fades in over
  200ms, since collapsing would trap readers parked at the bottom. Interrupted or consecutive
  approval swaps retarget from the live height/key; returning composer cards translate only
  (never opacity on the glass ancestor).

### 5. Model switcher

- **Label swap:** each text span returns over 260ms from `opacity 0.12 + 5px up + 2.5px blur`, with
  25ms between spans; the chip itself springs back on the ~430ms damped tap spring.
- **Dropdown:** 230ms 10px rise + 0.98→1 scale, **no opacity fade** (glass loses
  `backdrop-filter` below an ancestor with opacity < 1), anchored bottom-right.
- **Rows:** the root cells and each drilled-in pane (the model list, reasoning effort) stagger
  independently by `min(index, 6) × 18ms`, up to six rows. Entering a child pane animates only the
  rows that appeared: the dropdown card and root rows are not replayed. Going back to the root
  staggers the root rows again, and unrelated re-renders do not replay anything.
- **Check:** the selected option in the model list fades in over 160ms and springs on the ~580ms
  damped `scale 0.35→1` curve (peak around 1.07, back to 1). After switching models and reopening,
  the spring follows the new selection.
- The reasoning-effort pane keeps the host's native presentation; no custom slider is drawn.

### 6. Overlay entrances and exits

| Overlay | Enter | Exit |
|---|---|---|
| Tooltip | 120ms 4px rise (no fade) | 150ms clone fade |
| Menu / listbox | 200ms 6px rise + 0.97 scale (no fade) | 150ms clone fade |
| Dialog / alertdialog | 260ms 10px rise + 0.96 scale (no fade) | 150ms clone fade |
| Right panel (quick click / hold / keyboard) | 220ms 10px shift (no fade) | eligible panel: 150ms clone fade |

Searchable `[data-menu-popup]` menus and `[role=tooltip]` tooltips are included. The model
dropdown's entrance and exit follow the model-switcher/master switches only (`overlays=off`
does not disable it; `model=off` disables both).

Exits use a ghost clone: in the commit that removes the node, a fixed-position, `inert`,
non-interactive copy starts from the live `opacity / translate / scale / transform` at the
untransformed layout box, keeps scroll positions and form values, animates out over 150ms and is
removed. Panels above 600 descendants, containing media, or containing a glass composer/bubble
skip the clone.

### 7. Controls share one curve

Buttons, tabs, menu rows, inputs and links cross-fade hover/focus/press/state colours over
**130ms**, shadows and scale over **230ms**, and press settles at `scale 0.985` with a 130ms spring.
Base rules use zero-specificity `:where()`; composer/toolbar, transcript and model-trigger zones
carry explicit higher-specificity overrides, and the rest is left to host components. Settings
and header transitions are explicitly `none` under `motion=off` or reduced motion.
Prose only transitions **color** — font-size and line-height are layout properties, and animating
them would reflow the whole transcript.

### 8. Scroll, panels and session switching

- **Back to bottom:** a 420ms hand-written easeInOutCubic tween; wheel/touch, PageUp/arrow keys or
  a scrollbar drag cancel it so it never fights the reader. Button labels in Chinese, English,
  Japanese, Spanish, French, Portuguese, Russian and German are recognised.
- **The viewport on send:** when a message is sent from above the tail, the host has exactly one
  answer — put the viewport on the tail — and the default profile takes the `scroller.scrollTop =
  floor` path rather than a smooth scroll. For the length of that one send the plugin takes over
  the *write*: **Glide to the bottom** runs the same 420ms curve as the back-to-bottom button,
  **Stay where I am** refuses to move at all, and **Jump to the bottom** leaves the host alone. The
  claim expires by itself after 1.6s (otherwise it would swallow the button's scroll) and is never
  installed when the reader is already at the floor. See Settings for the three choices.
- **Follow:** the host keeps its own "am I at the bottom" decision; the plugin never moves the real
  scroll position and only turns the host's follow into a visible glide during a live turn (see
  the next section). A reader who scrolls away is left alone.
- **Todo and dock panels:** 330ms height animation, one animation per element; reversals continue
  from the live animated height, cancel the old fill, then measure the natural target; a
  `display:contents` dock slot animates its real visible child. Keyboard toggles are covered.
- **Session switch:** 240ms `translateY` on the compositor (no whole-tree fade), no reflow of long histories.
  Disabled by `chat=off`, `motion=off` and reduced motion; a new chat hero
  (`data-content-phase="hero"`) is not treated as a history switch.

### 9. While the model writes: continuous follow, no stop at the floor

This is the core fix. The host's own follow assigns `scrollTop` directly within 25px of the floor, so once it catches up with output the scroll motion stops. Now:

- **The flow ledger catches floor growth.** While the reader is at the floor and the host is following, the ResizeObserver pair on the flow column and scroll viewport appends each floor growth Δ as **380ms additive compositor translation** on the column (`cubic-bezier(0.22, 0.61, 0.36, 1)`). The real `scrollTop`, following state, scrollbar and virtualizer stay untouched; old rows first hold their position and then glide up as tracks decay. Every new piece of content appends its own track without restarting existing ones, so continuous output is one coherent motion.
- **No column translation away from the tail.** When the reader scrolls up or is mid-transcript the host does not follow, and the column receives no transform. A new row only reveals itself in place with a 320ms `clip-path`, leaving rows above and the scroll position fixed. Wheel, touch, drag, keyboard scrolling, send viewport claims (smooth / keep) and turn end all release this layer; a hidden document does not start tracks.
- **Returning to a running conversation** rebinds the flow, scroller and both ResizeObservers immediately. With `[data-streaming]` / `[data-chat-running]` / `[data-holding]` present, history is not replayed; only subsequent real floor growth is carried.
- **Tail rows and the hint share one ledger.** Streaming answer growth, a reasoning row appearing inside a process group and hint open/close all enter through real floor deltas. The hint's own 180ms/260ms height animation owns only its box; the column offset is handled once by the ledger, with no mutual freeze or timed skip.

### 10. Waiting for output

After sending, a `Waiting for output` row breathes over 1400ms until output starts (the assistant
row is mounted with `data-streaming`), reasoning or tool content appears, or a review/analysis
notice takes over; a 90-second cap cleans up. It is inserted **only after the new bubble has been
committed**, plus a beat (~160ms) so the bubble starts and plays its own entrance first: the order
is always bubble → status, never a status row placed under the previous message and then moved. Its
180ms entrance uses height and top/bottom margins; its 260ms exit (`cubic-bezier(0.37, 0, 0.63, 1)`)
eases in and out while the column offset is carried by the same additive ledger as §1 / §9.

**0.3 / 0.4 host note:** both hosts mount context-injection rows and an empty
`[data-step-process]` seat alongside the bubble before the first token. Neither placeholder counts
as started output now; real thinking rows (`data-variant="think"`), tool calls
(`data-chat-call-id`), commands, errors and turn-tail rows still retire the hint. On isolated
`0.3.0-rc.4` and `0.4.0-alpha.1` with a 2.6s slow-first-token mock, the row appeared about 0.2s
after the bubble, played its full 260ms exit as the first token arrived, and left no residue. A
future host that commits the first token together with the bubble (no bubble before output) still
cannot get a hint out of thin air.

### 11. The whole table

| Surface | Duration | Curve / mechanism |
|---|---|---|
| Row reveal (off-tail / short chat) | 320ms | `clip-path: inset(0 0 100% 0 → 0)`, clips only the new row |
| Row reveal (followed tail) | 380ms per growth | additive `translateY` compositor tracks, summed |
| Send → scroll to the floor | 420ms | easeInOutCubic (the back-to-bottom curve) |
| Row horizontal settle | 220ms | `cubic-bezier(0.22,1,0.36,1)` |
| Disclosure open / close | 340 / 260ms | same, WAAPI |
| Draft text lift | 380ms | `cubic-bezier(0.42,0,1,1)` (ease-in, independent compositor clock covering the host commit window) |
| Ghost drift / composer collapse | 200ms | `cubic-bezier(0.33,0.7,0.25,1)` (more evenly spread than the old near-instant start); shares one timeline with the spacer |
| Composer typing growth | 200ms | same (grow only) |
| Control colour / scale release | 130 / 430ms | `ease-soft` / real damped `tap` spring (`linear()`, cubic fallback) |
| Menu / dialog / tooltip enter | 200 / 260 / 120ms | `ease-out` |
| Menu ghost exit | 150ms | `ease-out` |
| Model label swap | 260ms (25ms stagger) | `ease-out` |
| Model dropdown / rows / check | 230 / 18ms stagger / 580ms | `ease-out` / physical `pop` spring on check scale only, with a separate 160ms opacity tween |
| Live smooth follow | ~250ms settle | critically damped second-order follower, ω=22.22 rad/s (same mean lag as τ=90ms), for the whole turn |
| Tail streaming growth | 380ms per floor Δ | appends additive tracks; no row height/margin writes |
| Back to bottom | 420ms | easeInOutCubic |
| Session switch | 240ms | `ease-out` (translate only, compositor) |
| Todo / dock panel | 330ms | `ease-out` |
| First-token pulse | 1400ms loop | `ease-in-out` |
| Waiting-row entrance / exit | 180 / 260ms | entrance `0.22,1,0.36,1`; exit `cubic-bezier(0.37,0,0.63,1)` (height + top/bottom margins) |

### 12. Feel, compatibility and input boundaries: real damped motion, a calmer follower and a quieter hot path

This release brings a motion-as-material philosophy — real physics instead of ornamental bounce,
and a strict frame budget — into the plugin's own single-file engine. It keeps only what suits a
quiet chat client: no WebGL / Canvas showpieces, no theatrical bounce. Every behaviour below is a
real part of this plugin and can be checked numerically or against recorded frames.

- **Composer glass stays when focus leaves.** In the light theme the host's later-injected card rule
  tied the plugin's selector and replaced the translucent fill with an opaque surface. The glass fill,
  gradients, blur and shadows are now independent of stylesheet injection order. Dark theme, the focus
  lift and turning glass off keep their previous behaviour.
- **IME confirmation no longer plays the send animation.** A shared `createImeGuard()` covers active
  composition, legacy `keyCode 229`, and the 10ms tail after `compositionend` that WebKit/Safari uses
  to deliver the closing Enter. Confirming a candidate keeps the real editor visible and appends no
  upward ghost; a real Enter-to-send still plays normally.
- **Real damped spring tokens.** At module evaluation a closed-form damped harmonic oscillator
  (`m·x″ + c·x′ + k·x = 0`) is sampled into CSS `linear()`, so CSS transitions and WAAPI play it
  without any new per-frame JavaScript. Both presets share stiffness 420. `tap` (damping 32,
  ζ≈0.781, ~1.97% overshoot, 430ms) is the control release. `pop` (damping 24, ζ≈0.586, +10.34%
  progress overshoot, peak ~189ms, 580ms) is reserved for the model check icon and an arriving
  send button. The check's actual `scale` starts at 0.35 and peaks around 1.067; the send CTA starts
  at 0.92 and peaks around 1.008 — tactile, not theatrical. Opacity uses a separate short tween so
  it never clamps at 1 and blinks on the undershoot. Engines without `linear()` keep the old
  `cubic-bezier` and lighter timing.
- **Press follows the finger; release carries the tone.** `:active` uses the 130ms overshoot-free
  `ease-soft`; the `tap` spring plays only on release. Springs animate `scale` / `transform` only.
- **Live rows are handed to the compositor only.** Followed growth is an additive `translateY`
  track on the column (380ms per growth, `composite: 'add'`); off-tail reveal is a per-row
  `clip-path` (320ms). Neither path writes row height, margin or mask, or reads layout per frame.
  The older critically damped JS follower remains only as a fallback outside the active reveal
  ledger; it is never stacked with a Reserve track and no longer handles followed growth that is
  already in the floor ledger.
- **Field diagnostics cost nothing by default.** The 100ms send sampler, per-batch reason arrays,
  ring buffer, synchronous storage write and window error listeners are all opt-in. A normal send
  installs none of them, and `smoke-apply` no longer waits on an orphaned 1.2s diagnostic timer.
  For isolated debugging set `localStorage.setItem('dsh-better-ui-motion.debug','1')`, reload, and
  remove it afterwards. `__dsmPerf.enable()` remains a separate timing sampler.
- **Zero layout writes on live rows.** The old `stageTick` read-before-write pass, 80ms
  re-measure, max-height clamp and fade mask are gone. `onFlowLagLayout` reads the floor once after
  layout and hands its delta to a microtask batcher; the callback writes no style itself.
- **Section gating and ownership.** The model menu follows the master/model switches rather than
  the chat zone; label swaps, the arriving send CTA, right-hand panel, and the waiting hint's height
  opening respect the master or reduced-motion state and belong to engines that can cancel them.
  Unmount clears dataset markers too. The zero-specificity control transition no longer interpolates
  `box-shadow` for every button; colour and spring press feedback remain.
- **No bounce when a Turn closes.** The host hides folding rows synchronously in the click task, so
  a reader parked at the tail first sees `scrollTop` clamped to the collapsed floor; the plugin then
  restores the rows on the next rAF for its height WAAPI, one layout behind. Now click capture
  remembers whether the reader was at the tail. Once a real disclosure animation is accepted, the
  same flush anchors `scrollTop` to the live floor and follows it only for that short animation:
  the bottom content stays still and the header settles monotonically instead of dropping then
  springing back. This applies only when the reader was already at the tail; wheel, touch, drag,
  keyboard paging, or any external scroll releases it immediately, and finish/cancel/unmount clean
  up every listener and frame. Rapid close→open reversal is also retargeted from the live
  height/margin/opacity to the natural open row, with no stranded inline clip or last-frame jump.

---

## Why it feels smooth

Animation is easy; not jittering, not stuttering and not fighting the user is the hard part:

1. **Live rows no longer create layout.** The host lays each row out once at its natural size;
   the plugin writes compositor animation only. Followed growth uses additive `transform`,
   off-tail reveal uses `clip-path`; no `height`/`max-height`/`margin` and no `mask-image`, so the
   common "relayout the whole column every frame" wobble cannot occur.
2. **One ledger, additive only.** Floor growth enters one ResizeObserver ledger; each growth
   appends an independently decaying track and never cancels or restarts a running one. While a
   slow React commit holds the main thread, motion already handed to the compositor keeps going.
   Wheel, touch, hidden document, session switch and dispose release everything together.
3. **Tail and off-tail are two explicit paths.** The column is translated only while the host is
   actually following the tail (`data-chat-following-tail` and at the floor). Otherwise only the new
   row clips itself in. The plugin never moves old content the reader is looking at, and never
   uses a short conversation's column as a scroll canvas.
4. **Animations have owners and verify identity.** Every track removes itself on finish/cancel;
   `will-change` stays on the column only while tracks run and is cleared with the last one. Start
   states live inside animations, so a React re-render cannot replay or freeze them.
5. **Event-driven, no layout polling.** Growth comes from real floor changes reported by
   ResizeObserver. Gestures and send viewport claims exit the reveal path immediately; an idle
   chat runs no frame loop and reads no layout.
6. **Never fight the reader.** Scrolling up, wheel/touch/pointer and keyboard paging release
   automatic behavior immediately; send scrolling and back-to-bottom still follow the user setting.
7. **The follow is a visual layer, returned at turn end.** Followed offsets exist only on the
   compositor and never change real `scrollTop` or host following state. Turn end, switch and
   dispose remove every transform, animation and observer.
8. **Designed to degrade.** WAAPI/additive/ResizeObserver/rAF/matchMedia are probed before any
   listener; a renamed host selector becomes "no reveal", never a broken layout or thrown error;
   retries are capped.

---

## Install

### 1. Add plugin in the desktop app (recommended, no shell)

Open **Plugins → Add plugin** and paste this line into "Package name or address":

```
https://github.com/GGbond553/dsh-better-UI-Motion/releases/download/v1.3.4/dsh-better-ui-motion-1.3.4.tgz
```

That downloads the roughly 1.2 MB prebuilt package instead of cloning the repository. Pasting the repository
address `https://github.com/GGbond553/dsh-better-UI-Motion` works too, but it pulls the whole
repository, icons and docs included, and is noticeably slower.

Fully quit and restart DSH (a page refresh is not enough). On the first start the console shows:

```
[dsh-better-ui-motion] v1.3.4 module evaluated
[dsh-better-ui-motion] v1.3.4 active (19 controllers)
```

### 2. Plugin market

Search for `dsh-better-UI&Motion` or `dsh-better-ui-motion` in the DeepSeek Harness plugin market
(dshmarket), install, then fully quit DSH and start it again.

> The market catalog is driven by
> [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin). If it does not appear
> in the market yet, use option 1 to install the prebuilt package.

### 3. Command line (cmd / PowerShell only)

```powershell
dsh plugin --profile desktop add https://github.com/GGbond553/dsh-better-UI-Motion/releases/download/v1.3.4/dsh-better-ui-motion-1.3.4.tgz
```

Git Bash and other MSYS shells do not resolve an extensionless `dsh` through `PATHEXT`, so they need
the extension:

```bash
dsh.cmd plugin --profile desktop add https://github.com/GGbond553/dsh-better-UI-Motion/releases/download/v1.3.4/dsh-better-ui-motion-1.3.4.tgz
```

The four ways this looks broken when it is not:

- `dsh` reaches the user PATH from the desktop installer, so a terminal opened before that install
  does not have it. Open a new one.
- `--profile desktop` is accepted only by the CLI that ships with the desktop app. If a standalone
  npm `@deepseek-ai/dsh` comes first on your PATH you get `error: profile "desktop" is managed
  exclusively by the Electron application`; that is by design, so use option 1 instead.
- On an unstable GitHub connection pnpm retries after `ECONNRESET`, and even the roughly 1.2 MB package can take minutes
  (2m05s measured here). Do not Ctrl+C; if it does fail, re-run the same command.
- A checkout installed with `link:` (local development) is replaced by the released package.

### 4. Local directory

```bash
git clone https://github.com/GGbond553/dsh-better-UI-Motion.git
```

Then use **Plugins → Add plugin** and pick the directory, or pass the absolute path to
`plugin_manager` `install_bundle`.

### Update

Update from the market, or reinstall a newer version with option 1 or 3. A full restart is required,
as with install.

---

## Settings

Open **Settings → Plugins → 动效&UI** (the rail entry and the page title are both the product
name — the package name never appears in the UI). Every on/off is an Apple-style switch, and
"Advanced controls" is a disclosure: click the row and it expands, with the chevron turning.
Inside it is grouped into Motion surfaces, Glass appearance and Experimental.

The three everyday settings sit on top: motion master switch, motion scale and viewport on send.
The rest lives in Advanced controls:

| Setting | Default | Range | Effect |
|---|---|---|---|
| Motion master switch | On | On / Off | Stops this layer's animation, keeps the static look |
| Motion scale | 1× | 0.25–2 (step 0.05) | Scales controllable CSS/WAAPI token durations; layout-clock main timelines stay calibrated |
| Viewport on send | Glide to the bottom | Glide / Stay / Jump | What happens when you send from above the tail (below) |
| Conversation motion | On | On / Off | Row stage, send timeline, session switch |
| Smooth follow while writing | On | On / Off | Lets new content glide into view while the model writes; off restores the stock instant follow (needs Conversation motion) |
| Disclosure heights | On | On / Off | Process groups, tool/reasoning cards, whole-turn fold |
| Menus and overlays | On | On / Off | Menu/dialog/tooltip enter and exit |
| Model switcher motion | On | On / Off | Label swap and dropdown stagger |
| Glass appearance | On | On / Off | Shared by the composer, question bubbles and header; off restores the opaque look |
| Glass blur | 8px | 4–24 (step 1) | Lower reveals more underneath |
| Glass opacity | 40% | 20–80 (step 2) | Lower makes the composer and bubbles more transparent |
| Glass saturation | 130% | 100–200 (step 5) | Higher makes colours behind the glass more vivid |
| Rim sweep | On focus | Focus / Always / Off | Default sweeps once when the composer gains focus |
| Lazy rows (experimental) | Off | On / Off | Off-screen rows keep only a placeholder size |
| UI language | Follows DSH | 中文 / English | Settings copy follows Settings → General → Language immediately |

Changes apply immediately and persist (a 150ms trailing write while you drag; closing the settings
page or the window flushes the last change at once). The footer shows how many settings differ from
their defaults, "Restore defaults" resets everything and is dimmed when nothing changed. Another DSH
window that writes the settings reaches this one through a `storage` event. Out-of-range or
off-step stored numbers are clamped and snapped to the control's step, and fields that cannot be
read fall back to their defaults.

Dependencies are visible on the controls: with the motion master switch off, scale, the motion
surfaces, smooth follow and the rim sweep dim and become inoperable; with Conversation motion off,
smooth follow dims too; with Glass appearance off, blur, opacity, saturation and the rim sweep dim.
Dimming never forgets the stored choice — turning the parent back on restores it. "Stay where I am"
for Viewport on send is a position policy rather than motion, so it always stays available; when
motion is off or the system asks for reduced motion, "Glide to the bottom" behaves as "Jump to the
bottom".

"Viewport on send" has three settings:

- **Glide to the bottom** (default): after a send the viewport travels to the tail on the same
  420ms curve the back-to-bottom button uses instead of teleporting. The floor is re-read every
  frame, so an answer that has already started streaming lands on *its* floor; once there the host
  still believes it is following, and streaming keeps following.
- **Stay where I am**: nothing moves. The plugin tells the host that this scroll was not its own, so
  it stops following by itself instead of pulling you back on every content resize. Scroll to the
  bottom (or press back-to-bottom) to resume following.
- **Jump to the bottom**: the host's own behaviour, unchanged.

---

## Question-bubble glass material

Every question you send — the bubble the host tags with `data-message-bubble` — is now its own piece of liquid glass:

- **Keeps the bubble's own hue.** The fill starts from DSH's own bubble colour (pale blue in the light theme, deep neutral slate in the dark one) and adds a translucent refraction gradient, so it still reads at a glance as "the message I asked".
- **Three layers of light.** A white highlight at the top-left, a one-pixel light rim cut at 135°, and a cool blue inner refraction at the bottom; each theme has its own values, with text contrast first.
- **Real backdrop blur.** `backdrop-filter: blur() saturate()` shares Blur and Saturation with the composer and header from Settings; the fill follows the same opacity slider, a little denser on bubbles to stay readable (70% at the default, 50–92% across the 20–80 opacity slider).
- **Switchable.** Turning off Glass appearance restores the bubble, composer and header to DSH's stock opaque look together.

---

## Tuning and turning it off

- **Slower / faster:** the Motion scale setting, or `:root { --dsm-scale }` directly.
- **Everything off:** `--dsm-scale: 0`, or the master switch.
- **Native scrolling only:** turn off Smooth follow while writing; output falls back to the stock
  instant follow while every other motion stays.
- **Only the material off:** turn off Glass appearance; motion stays.
- **Shape the glass:** blur (4–24px), opacity (20–80%), saturation (100–200%) and rim sweep
  (focus / always / off) are all in Advanced controls; the first three apply to the composer, question bubbles and header alike.
- **OS level:** enabling Reduce motion keeps the static appearance and drops animation.
- Disabling the bundle removes the stylesheet, markers and listeners; the stock UI returns.

---

## Performance

- **Natural live layout + compositor reveal.** Long conversations (measured at 77 turns / >300 rows) enable `content-visibility:auto` for offscreen history rows only during a live send/turn, after one batch seeds their real `contain-intrinsic-size`, so toggling the layer never collapses height. New rows and streaming answers no longer write `max-height`/`margin-top` or read row heights per frame: followed growth is additive `transform` on the flow column (380ms per growth, appended without restarting running tracks); off-tail reveal is a 320ms per-row `clip-path`.
- **Before/after measurement** (same isolated real DSH Web, long transcript): row `style` writes over one followed send dropped from **244 writes across 38 distinct timestamps, continuing up to 9.2s into the turn**, to **96 writes all in one 22ms batch** (only the one-off lazy `contain-intrinsic-size` seed; zero `max-height`/`margin-top`, zero per-frame writes). During streaming, ResizeObserver only appends real floor growth as compositor tracks; peak concurrency in the sample was 15 tracks on the column, with zero row layout writes and `pageerror` 0 in the isolated run.
- **Follow and bounds:** on a followed send, the host scroll advance and column transform apply on the same frame while old rows stay at the same position. Sending off-tail no longer produces the old 249px overshoot. Scrolling up 420px during streaming while waiting for a new row: old rows move **0px per frame** and column transform stays `none`. Hidden documents, wheel/pointer, smooth/keep send claims append nothing; gestures and dispose cancel every track and restore `will-change`.
- **Host commits still stall:** in the isolated runtime, the React commit of a send brings a 60–100ms main-thread task even with all plugin motion off; that is the host/render baseline, not added animation. Because additive tracks are compositor animations, reveal motion already started is not frozen by that stall and caught up in one frame. Real `scrollHeight`, `followingTail` and virtualizer state remain owned by the host's real scroll position; the plugin adds only visual offset.
- **Lazy lifecycle:** auto lazy rows stay limited to long live conversations (≥48 direct flow children), seeded before enabling; switch, disable and dispose clear `contain-intrinsic-size` and `data-dsm-lazy-size`.
- **Overlays and disclosures:** disclosures 340/260ms, the send ghost 380ms and composer collapse 200ms remain independent WAAPI timelines owned by their controllers; they do not share observers with live-row reveal. Exit clones cap at 600 nodes/media/glass; an entrance yields to a host animation and does not replay within 500ms on the same surface.
- **Zero default diagnostics:** no 100ms sampler interval, no per-batch reason arrays, no `localStorage` writes unless `dsh-better-ui-motion.debug` is explicitly set. `__dsmPerf` remains a separate opt-in sampler.
- The glass, model menu, disclosure, dock/todo and scrollbar paths remain event-driven with separated reads/writes; `scripts/motion-hygiene.cjs` plus isolated frame captures guard the remaining invariants.

## Compatibility and fallback

- Targets the DeepSeek Harness web client and locates elements only through published contracts
  (`data-*`, `role`, `aria-*`), never hashed class names.
- If a future host renames a structure, that surface degrades to "no animation" without errors or
  layout damage.
- **Declared support: DSH `0.3.x` and `0.4.x`.** `package.json` sets `engines.dsh` to
  `^0.3.0-rc.1 || ^0.4.0-alpha.1`. Under SemVer prerelease matching, the first arm accepts
  `0.3.0-rc.1` and later 0.3 prereleases/finals plus `0.3.x` patches; the second accepts
  `0.4.0-alpha.1` and later 0.4 prereleases/finals plus `0.4.x` stable patches, and never `0.5`.
  The host validates against this range and refuses anything outside it with
  `incompatible-version`.
- **This release was verified on isolated real Web instances of `0.3.0-rc.4` and
  `0.4.0-alpha.1`** with the same single-file `client.js` (19 controllers, zero page errors).
  The 0.4 alpha build keeps the row/header/send/disclosure/overlay `data-*` contracts. Its model
  picker still drills from root cells into a `role="group"` pane; the controller now watches the
  opened menu for pane changes, so the new model rows, reasoning-effort rows and checked icon all
  animate, returning to the root and reopening work, and `model=off` / master / reduced motion stay
  silent for the drilled pane as well. Early context rows and the empty process seat mounted beside
  the bubble on 0.4 alpha no longer retire the waiting hint before output.
- Audited on both rc builds: module registration, the `ctx.slots` / `ctx.locale` surfaces and every
  `data-*` contract this plugin uses are unchanged. 0.3.0 turned
  `[data-chat-running]` from a screen-reader-only status into the painted "deep diving" status row
  (~44px tall). The plugin shows **neither the row nor its space**: it is collapsed to zero height in
  place (`height`/`min-height`/`max-height: 0` plus `overflow: hidden`, because a flex item's
  automatic minimum size is content-based) rather than taken out of flow — the host reserves that
  tail slot for the row and hands the same slot to a completed Turn's actions row. Result: invisible,
  unclickable, still in the accessibility tree, zero footprint, and every host selector still
  matches.
- `[data-chat-motion]` now means two different things in 0.3.0: the motion window on the whole column
  and "this row is being folded by the host". The plugin yields only to the second
  (`data-chat-motion="collapse|reveal"`); matching the first disabled every disclosure animation for
  the duration of a live turn.
- Light and dark themes are supported; the light theme's header paints no black divider.
- Requires Web Animations, ResizeObserver, `:has()` and `backdrop-filter` (current Chromium /
  Electron). Missing capabilities skip the related effect.

---

## Known limits

- Streaming prose is still **not** a typewriter: text arrives at the host's pace. The plugin keeps
  the current tail row growing on its height curve and follows smoothly within a live turn, but it
  does not animate characters.
- The smooth follow is a **visual layer**: it translates the conversation flow and never changes
  the real `scrollTop`. The virtualizer's overscan must cover that shift (capped at 360px);
  larger jumps settle instantly.
- History loads, paging up and returning to an old session do not replay entrances, by design.
- The reasoning pane and the model menu's search field keep the host's native look.
- Very large overlays (>600 descendants), panels containing media, or panels containing a glass
  composer/bubble skip the exit clone, avoiding a deep copy and a second glass sample.
- The card-close content overlay is skipped above 400 descendants, with media, or outside a real
  layout tree; if the host already deletes the body before the click callback, it cannot be kept.
- The waiting row depends on the host committing the user bubble before first output.
- With motion or reduced-motion off, ordinary sends (not **Stay where I am**) leave the instant
  collapse/follow to the host; **Stay where I am** is still held by geometry.
- Fixed 150ms exits, 330ms Todo/Dock, 420ms scroll-to-bottom and 240ms session slide are calibrated
  values and do not scale with Motion strength; the other tokens scale with `--dsm-scale`.
- No opacity entrance on a glass ancestor: opacity below 1 disables `backdrop-filter`, so rows,
  overlays and the session switch animate travel/scale only.
- A row's 220ms settle is horizontal-only (6px). Vertical reveal belongs solely to followed
  additive tracks or the off-tail clip; stacking them is what used to read as a bounce.
- Drilling into a plugin-owned `detail` pane inside the model dropdown (for example "Agent Teams")
  leaves **no "back" control**; only `Escape` / `Shift+Tab` return to the root menu. That is a gap in
  the host's pane API — `ModelMenuControls` exposes `locked` / `dismiss` / `reportFailure` and no
  `back` — so the plugin neither takes it over nor fakes a back button.

---

## References and thanks

This release borrows performance and glass-safety ideas from two community projects (ideas only,
independently implemented):

- [dsh-better-motion](https://www.npmjs.com/package/dsh-better-motion) (MIT): transform/translate-only
  card entrances, never fading through a glass ancestor, yielding to host-owned animations, and a
  rect/time window that stops a re-created portal from replaying.
- [dsh-motion-complete](https://github.com/YUXI-Dev/dsh-motion-plugin) (MIT): the MiMo-derived
  120/180/200ms motion tokens and the enter-slow/exit-fast discipline; this release tightens overlay
  entrances to 120/200/260ms and exits to 150ms. It patches host build artifacts, which this plugin
  deliberately does not do.

---

## FAQ

**How is this different from a theme plugin?**
It does not reskin anything: same theme, same colours, same fonts. It changes **motion** — how a
thing arrives, opens, folds and follows. A theme decides what the app looks like; this decides how
it moves.

**Does it slow DeepSeek Harness down?**
Live rows no longer write height or margin: at a followed tail each floor change appends one
compositor track, and away from the tail the column is not moved at all. Floor comparisons are
sampled at 250ms, and long-transcript lazy rows are seeded once before the layer turns on.

**Which versions are supported?**
DSH **0.3.x and 0.4.x**, declared as `engines.dsh: "^0.3.0-rc.1 || ^0.4.0-alpha.1"`: the 0.3 line
from `0.3.0-rc.1`, and the 0.4 line from `0.4.0-alpha.1` through release and later `0.4.x` stable
patches. This version verified animations and the settings page on isolated real Web instances of
**0.3.0-rc.4 and 0.4.0-alpha.1**. A renamed anchor degrades to "no animation" — never an
exception and never a half-written state.

**Can I turn parts of it off?**
Yes: a master switch, a speed scale (0.25–2×), eight switches (the master plus seven per-surface ones:
conversation, smooth follow, disclosures, overlays, model switcher, glass appearance, lazy rows), the
glass blur / opacity / saturation / rim sweep controls and the "viewport on send" choice. All apply
and persist immediately.

**Does uninstalling leave anything behind?**
No. Disabling removes the stylesheet, every `data-dsm-*` marker, listener and observer; disposing
mid-animation clears the inline heights, masks and rims it owned, and the app returns to stock.

**Why is nothing animating on my machine?**
Check in order: ① the OS "reduce motion" setting (the plugin degrades to the static look);
② the master or per-surface switch; ③ a host upgrade that moved an anchor (the UI works, nothing
moves — please open an issue with your DSH version); ④ another bundle replaced the plugin
(the console should say `[dsh-better-ui-motion] v1.3.4 active (19 controllers)`; no line means it
is not loaded).

**The glass looks blurry on Windows?**
`backdrop-filter` needs GPU compositing. Over remote desktop, on a virtual GPU or with hardware
acceleration disabled it degrades to a flat translucency — everything keeps working, there is just
no real blur (the composer, question bubbles and header alike). Lower "Glass blur" or switch the
glass off and keep the motion.

**Will it conflict with other plugins?**
It only reads the contract the host publishes (`data-*` / `role` / `aria-*`). It does not patch build
artifacts, does not touch global prototypes and does not claim host events, so theme, sidebar and
tooling plugins coexist with it.

**Are the screenshots real?**
Yes. Every marketplace still is a raw PNG taken from an isolated, genuinely running DSH Web
0.3.0-rc.4 instance with this plugin loaded, stored in `assets/market/` together with capture
evidence. No HTML imitation of the host and no stale illustration is presented as the current UI.
A still shows real static appearance and configurable controls; it does not pretend to be the
animation itself.

---

## How it is verified

`client.js` is a single file with no build step. The controller assertions run the real controllers
against a controllable fake DOM and a fake clock — no browser required; a read-only version audit
sits alongside them:

| Script | What it asserts |
|---|---|
| `scripts/smoke-apply.cjs` | All 19 controllers install and dispose, without touching a missing API |
| `scripts/session-switch.cjs` | A session switch starts its entrance **inside the committing callback**, and never replays |
| `scripts/settings-render.cjs` | No checkboxes; 8 switches and 4 sliders, group headings and a `0fr/1fr` panel; out-of-range / off-step values clamped and snapped; dependent controls disabled; restore defaults; unmount flush; cross-window `storage` sync |
| `scripts/row-stage.cjs` | Live-row natural-layout contract: no height/margin writes; additive tracks at a followed tail, in-place clip otherwise; the flow observer chooses one owner before paint |
| `scripts/send-view.cjs` | The instant jump is refused and eased instead; `keep` does not move; a send always ends on the floor; an IME Enter during composition, legacy 229 or the `compositionend` tail never plays the send ghost, while a real Enter after the tail still does; the real editor is never hidden (focus stays), the card carries the ghost marker, the first input/composition/pointer reclaims the ghost without disturbing the reservation, and a bare modifier does not cancel it |
| `scripts/motion-physics.cjs` | Closed-form spring rest/overshoot/undershoot/timing, and the critically damped follower's zero initial velocity, no overshoot and velocity continuity across stacked steps (pure math, not a browser performance measurement) |
| `scripts/motion-hygiene.cjs` | Diagnostics disabled by default leave no storage writes or timers; composer glass pins its layers against stylesheet injection order, the IME guard covers flags, legacy keyCode, closing tail and stale focusout; tail-only disclosure pin lifetime/capture gesture/keyboard release, live-state reversal handoff, long-live lazy size-first/only-preseeded-rows, natural live-row layout with additive reveal tracks (not a browser substitute) |
| `scripts/version-audit.cjs` | Version audit: every plugin version token in public text files must equal `package.json`; the two `client.js` boot lines, both README install URLs and console samples, and the newest CHANGELOG entry must all name the current version; old numbers are allowed only in CHANGELOG history |

The numbers in this document came from measuring the real app frame by frame (a 60fps screen
recording compared frame to frame — that is how the six single-frame 20–40px jumps were found), plus
the plugin's own send diagnostics in `localStorage['dsh-better-ui-motion.diagnostic']`.

---

## Feedback and contributions

- **Bugs and questions:** open a [GitHub Issue](https://github.com/GGbond553/dsh-better-UI-Motion/issues)
  with the DSH version, plugin version, steps to reproduce and any console output. Issues are read.
- **Good changes:** PRs are welcome. Read the invariants at the top of `client.js` first (no jitter,
  no leaks, degrade gracefully), run `node --check client.js` and `node scripts/smoke-apply.cjs`, and
  describe the reproduction and verification in the PR.
- **Ideas for new motion:** an issue describing the surface and the intended rhythm is enough; you
  do not need to write code first.

---

## Development

```bash
node --check client.js          # syntax
node scripts/smoke-apply.cjs    # DOM shim smoke test; expect SMOKE_OK effects: 19 disposers: 19
node scripts/session-switch.cjs # session-switch ordering; expect SESSION_SWITCH_OK plays: 4
node scripts/settings-render.cjs # settings page shape; expect SETTINGS_OK switches: 8
node scripts/row-stage.cjs      # natural-layout/additive reveal contract; expect ROW_STAGE_OK ...
node scripts/send-view.cjs      # viewport on send; expect SEND_VIEW_OK ...
node scripts/motion-physics.cjs # analytic spring/follower checks; expect MOTION_PHYSICS_OK ...
node scripts/motion-hygiene.cjs # zero-cost default diagnostics and invariants; expect MOTION_HYGIENE_OK ...
node scripts/resource-count.cjs # observer/listener counts
node scripts/version-audit.cjs  # version audit; expect VERSION_OK <current> ... — run before every release
```

`client.js` is a single client module (the host loads one entry, so it cannot be split into several
files); `index.js` is an empty Host half. The stylesheet lives in `§0`; controllers are grouped in
`§1–§9`.

After a change, the safest check is a real DSH with a **full quit and restart**. When the plugin is
installed with `link:` a window reload also re-reads `client.js` from disk (the
`v1.3.4 module evaluated` line appears again in the console); a copy installed from GitHub or the
market has to be reinstalled to change version.

---

## Keywords

If you are searching for any of these, this is probably the repo you want:

**Platform**: DeepSeek Harness plugin · DSH plugin · DSH bundle · DeepSeek Harness UI ·
Electron desktop client polish · Cordis plugin development ·
**Motion**: conversation motion · message bubble entrance · row growth from zero height ·
streaming scroll follow · send animation · composer collapse · process group and tool card
disclosure heights · menu and dialog entrances · model switcher motion · easing curves
(`cubic-bezier`, spring, WAAPI) ·
**Material**: liquid glass · glassmorphism · translucent composer · rim sweep ·
**Engineering**: zero dependencies · no build step · per-surface switches · frame-level performance
(forced layout, compositor layers, `translate` over `top`) · degrade-safe against host renames.

---

## License

[MIT](LICENSE) © 2026 GGBbond553

Not affiliated with DeepSeek. The plugin only changes presentation; it sends and collects no
conversation data.
