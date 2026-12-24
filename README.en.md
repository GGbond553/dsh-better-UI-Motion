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
| New answers pop in, or bounce before they settle | Rows grow from **zero height** on a calibrated curve — 0px on the first frame, 1px on the second |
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

In one line: **new content grows in; old content folds back.**

| Surface | Motion |
|---|---|
| Sending a message | The draft text slides out of the card on a curve, the card collapses exactly once, and the answer grows from zero height |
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

### 1. The row growth curve: the signature effect

A new row does not appear at full size. It grows from **zero height** to its natural height on a
rate curve calibrated to **660ms of total travel**:

- The internal rate is derived from the distance, so a 2px row, a 40px row and a 400px row all
  settle at about 672ms. Short rows do not flicker; long answers do not make you wait.
- The **first growth of a row is an entrance, and it starts at a real zero**: 320ms of
  ease-in-out (`0.5 − 0.5·cos(πt)`, zero slope at both ends). Measured frame by frame the
  height reads `0, 1, 2, 4, 6, 8, 10, 13, …, 38` — zero on the first frame, one pixel on the
  second. Later growth of the same row still uses the catch-up law below: that is following
  content, not entering. And a row the host commits **empty** — which is what the user bubble
  is — is given a target of zero, never a placeholder. It used to be floored to 12px, so the
  empty box grew to 12px (nothing painted, so nothing looked wrong), the bubble landed inside
  a box that was already 12px tall, and its first paint was that top slice: "it shows a bit
  of the top edge first, then starts moving".
- It animates **`max-height` only** — never `height`, never `overflow` — so the row keeps
  `height:auto`, children keep the same margin-collapse behaviour, and removing the inline style
  at the end does not jump.
- Cropping is done with a `mask-image` gradient: boxes over 100px get a 25px bottom fade that
  eases in over 150ms and out over 220ms.
- New rows are queued and clamped **inside the mutation callback itself**: all reads first, then all
  writes, at most one forced layout per batch. That callback is a microtask, so wherever the host
  inserts the DOM — a normal task, its own rAF, a `ResizeObserver` callback — the clamp still lands
  before the next paint. It never paints one frame at full height and collapses afterwards; that one
  frame is the whole of the "new row bounces" symptom. Height is written every frame (rounded to
  whole pixels, skipped when the rounding did not change), and re-measurement is throttled to 80ms.
- Playback is limited to an active turn (plus a 4-second tail window for files-changed and action
  rows). Loading history or paging up never replays entrances.
- Each row also settles **horizontally** over 220ms: 6px from the right for user rows, 6px from the
  left for every other row. The vertical offset and the scale are gone — the growth curve already
  owns the vertical axis, and an extra 8px rise plus a 0.985→1 scale put three vertical trajectories
  on the same content, finishing on different clocks. That combination is what reads as a bounce. It
  does **not** fade either: an ancestor opacity below 1 disables `backdrop-filter`, which would break
  the glass bubble during the entrance.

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

**Long-context send hardening (1.3.2):**

- **Size first, then go lazy.** Long transcripts (48+ direct flow children) enable
  `data-dsm-lazy-live` only while a send/turn is live. The old rule switched every row to the
  140px placeholder at once: on a 317-row fixture `scrollHeight` collapsed from 258,257px to about
  62,160px and the host had to reflow/re-pin the viewport. The controller now reads each row's real
  height in one batch, writes `contain-intrinsic-size: auto <measured>` inline, and only then turns
  on `content-visibility:auto`; scrollHeight stays unchanged. Only those pre-sized rows
  (`[data-dsm-lazy-size]`) join the live layer; tail rows that land after the send keep their real
  layout, so stage measurement no longer reads a new row as 140px. Closing the layer, switching
  sessions and unloading restore the inline values. In the real 317-row fixture scrollHeight stayed
  258,257px across the toggle (it dropped to 62,160px without the seeding).
- **Long-context send fast path.** While the auto lazy layer is active, user-echo, context and
  process rows no longer animate `max-height`, margins and fade masks every frame; they land at
  natural height with the compositor-only 6px X settle. Only the streaming answer row keeps the
  Reserve & Lag compositor `linear()` track. This removes the per-frame column relayout and host
  `ResizeObserver → followTail` chain during the send window.
- **Measured honestly.** Isolated real rc4 Web, clean 77-turn / 317-row fixture, 1269×621. In
  frame-by-frame CDP screencast, ghost text, bubble and following content changed about every
  14–20ms for 1/2/3-line sends; on a 1-line send the bubble was present ~110ms after Enter vs
  ~233ms in the user's recording of the old build, where the screen sat unchanged for ~150ms.
  The host's own React commits still cost 20–36ms of JS + style + forced layout each (with every
  plugin animation switched off, the host floor still drops on the order of 9–16 frames), so the
  plugin's goal is to remove its own extra layout/long tasks and cover the host commit window with
  compositor motion — not to claim a zero-drop 60fps host.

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

This is the core fix. The host's own follow assigns `scrollTop` directly within 25px of the
floor, so once it catches up with the output, the scroll has no animation left; a paragraph that
briefly touches the floor stops the motion even though the model keeps writing. Now:

- **The plugin glides the flow itself.** During a live turn, every time the host jumps to the
  floor the plugin shifts the conversation flow down by the same distance, then eases that offset
  back to zero over **about 250ms**. The real `scrollTop` never moves, so the host's follow state,
  scrollbar and virtualizer stay correct; the reader sees the content slide into place. Each new
  piece of content adds another small offset, so the glide keeps playing until the turn ends.
- **Released when the turn ends.** The offset and its gesture listeners are removed after the
  turn (including the 4-second tail window). A wheel, touch or scrollbar drag resets it
  immediately, and the plugin's own send bridge and back-to-bottom scrolling are never shifted.
- **The tail row keeps growing.** The row stage keeps the last live row clamped at its current
  height. When the model appends another paragraph to the same row, it keeps growing on the
  **660ms calibrated curve**; a newer row takes over when it arrives, and history still never
  plays.
- **Returning to a running conversation.** On a session switch the flow and scroller are rebound
  immediately. If the new conversation carries `[data-streaming]` / `[data-chat-running]` /
  `[data-holding]`, the plugin adopts the current tail row at its current height (nothing is
  replayed from zero) and continues following and growing it.

### 10. Waiting for output

After sending, a `Waiting for output` row breathes over 1400ms until output starts (the assistant
row is mounted with `data-streaming`), reasoning or tool content appears, or a review/analysis
notice takes over; a 90-second cap cleans up. It is inserted **only after the new bubble has been
committed**, plus a beat (~160ms) so the bubble starts and plays its own entrance first: the order
is always bubble → status, never a status row placed under the previous message and then moved. Its
180ms entrance and 180ms exit animate both height and top/bottom margins.

**0.3 / 0.4 host note:** both hosts mount context-injection rows and an empty
`[data-step-process]` seat alongside the bubble before the first token. Neither placeholder counts
as started output now; real thinking rows (`data-variant="think"`), tool calls
(`data-chat-call-id`), commands, errors and turn-tail rows still retire the hint. On isolated
`0.3.0-rc.4` and `0.4.0-alpha.1` with a 2.6s slow-first-token mock, the row appeared about 0.2s
after the bubble, played its full 180ms exit as the first token arrived, and left no residue. A
future host that commits the first token together with the bubble (no bubble before output) still
cannot get a hint out of thin air.

### 11. The whole table

| Surface | Duration | Curve / mechanism |
|---|---|---|
| Row entrance (first growth) | 320ms | `0.5 − 0.5·cos(πt)`, zero slope at both ends |
| Row growth (later) | 660ms calibrated | exponential rate law, written every frame |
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
| Tail row keeps growing | 660ms calibrated | clamp retained until the turn ends |
| Back to bottom | 420ms | easeInOutCubic |
| Session switch | 240ms | `ease-out` (translate only, compositor) |
| Todo / dock panel | 330ms | `ease-out` |
| First-token pulse | 1400ms loop | `ease-in-out` |
| Waiting-row entrance / exit | 180ms | height + top/bottom margins |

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
- **Critically damped live follow.** The old first-order decay reached peak speed on the event frame.
  The new analytic follower advances both displacement and velocity,
  `x(t)=(x₀+(v₀+ωx₀)t)e^(−ωt)`, with `ω=2/τ=22.22 rad/s`. It has the same mean lag as τ=90ms, starts
  from zero velocity and never overshoots. Each new host step adds displacement while keeping
  velocity, so consecutive arrivals form one continuous glide. Wheel, touch, dragging, pointer,
  large jumps and turn end clear both states. It still writes only the flow's visual `translate`:
  no real `scrollTop`, no layout read, no extra rAF. Repeated whole-pixel values are not rewritten.
  **The timing/velocity figures are from an independent synthetic model, not a phone-FPS promise.**
- **Field diagnostics cost nothing by default.** The 100ms send sampler, per-batch reason arrays,
  ring buffer, synchronous storage write and window error listeners are all opt-in. A normal send
  installs none of them, and `smoke-apply` no longer waits on an orphaned 1.2s diagnostic timer.
  For isolated debugging set `localStorage.setItem('dsh-better-ui-motion.debug','1')`, reload, and
  remove it afterwards. `__dsmPerf.enable()` remains a separate timing sampler.
- **One read pass, then writes.** `stageTick` reads every due dirty row's `scrollHeight` before
  writing any height, gap or mask. The 80ms measurement budget, whole-pixel writes, synchronous
  first clamp, `max-height` ownership and rAF pause during hold are unchanged.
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

1. **Layout reads and writes are separated.** One batch reads every measurement, then writes; the
   growth phase advances every frame, writes only changed whole pixels, and re-measures on an 80ms
   throttle. All due measurements are taken before the write loop. A send that used to
   queue 160 candidates at 40ms per frame now forces at most one layout per admission batch.
2. **No new layout is created.** The row stage animates `max-height` and crops with a mask; margins,
   sticky positioning and the host's layout stay identical. The send timeline no longer contains a
   single per-frame rectangle read either: the draft clone, the card collapse and the bridge spacer
   share one 200ms curve, and every motion is a `translate`/`height` animation.
3. **Measuring never lifts the clamp.** `scrollHeight` is read while the row is still clamped, so
   the transcript never grows for a frame and scroll readers never get bounced.
4. **Animations have owners and verify identity.** One animation per element; finish and cancel both
   check identity; the start state lives inside the animation, so a React re-render cannot replay or
   freeze it.
5. **Events, not layout polling.** Viewport pinning reacts to the host's `scroll` event; when nobody
   scrolls, that path costs nothing.
6. **Never fight the reader.** Auto-follow only when already at the bottom; wheel, touch and manual
   scrolling cancel it immediately.
7. **The follow is a visual layer, and it gives the host back.** It only exists during a live
   turn and only shifts the flow's `translate`, never the real `scrollTop`; the send bridge and
   back-to-bottom write natively and are never shifted twice; at turn end the offset and
   listeners are removed and the host is untouched.
8. **Designed to degrade.** WAAPI/ResizeObserver/rAF/matchMedia are probed before any listener;
   a renamed host selector turns into "no animation", never a broken layout; retries are capped.

---

## Install

### 1. Add plugin in the desktop app (recommended, no shell)

Open **Plugins → Add plugin** and paste this line into "Package name or address":

```
https://github.com/GGbond553/dsh-better-UI-Motion/releases/download/v1.3.2/dsh-better-ui-motion-1.3.2.tgz
```

That downloads the roughly 1.2 MB prebuilt package instead of cloning the repository. Pasting the repository
address `https://github.com/GGbond553/dsh-better-UI-Motion` works too, but it pulls the whole
repository, icons and docs included, and is noticeably slower.

Fully quit and restart DSH (a page refresh is not enough). On the first start the console shows:

```
[dsh-better-ui-motion] v1.3.2 module evaluated
[dsh-better-ui-motion] v1.3.2 active (19 controllers)
```

### 2. Plugin market

Search for `dsh-better-UI&Motion` or `dsh-better-ui-motion` in the DeepSeek Harness plugin market
(dshmarket), install, then fully quit DSH and start it again.

> The market catalog is driven by
> [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin). If it does not appear
> in the market yet, use option 1 to install the prebuilt package.

### 3. Command line (cmd / PowerShell only)

```powershell
dsh plugin --profile desktop add https://github.com/GGbond553/dsh-better-UI-Motion/releases/download/v1.3.2/dsh-better-ui-motion-1.3.2.tgz
```

Git Bash and other MSYS shells do not resolve an extensionless `dsh` through `PATHEXT`, so they need
the extension:

```bash
dsh.cmd plugin --profile desktop add https://github.com/GGbond553/dsh-better-UI-Motion/releases/download/v1.3.2/dsh-better-ui-motion-1.3.2.tgz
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

- **Long-context send/streaming optimization:** on long transcripts (measured on 76 turns / 313 rows / ~243k px of scroll content), a live send/turn automatically applies `content-visibility:auto` to **offscreen historical rows** (staged rows excluded; short chats and normal history browsing stay untouched). The assistant row that is actively streaming takes its natural layout **once** and reveals through Reserve & Lag: ResizeObserver supplies height deltas only, and both the 320ms cosine entrance and the calibrated 660ms growth become **one compositor `linear()` translate track** — no per-frame `max-height`/`margin-top` writes, no 80ms `scrollHeight` polling and no per-frame host ResizeObserver/ScrollFollow relayout. Once the answer row covers the viewport, the reveal translate moves from the whole `.column` onto **that row only** (a ~3k px layer instead of the 200k px column), so offscreen rows drop out of its intersection/paint path; a temporary `will-change: transform` is removed with the animation. Other rows, history sends, motion-off and reduced-motion keep the legacy clamp path; without WAAPI/`linear()` the existing rAF reveal remains as fallback.
- The persistent root flow observer is `childList`-only; a temporary `characterData` observer exists only while a legacy clamped row is growing, and Reserve rows are driven solely by ResizeObserver, so streaming tokens no longer trigger document-wide observation callbacks.
- **Measured in isolated real DSH Web 0.3.0-rc.4** (1440×900, headless Edge uncapped with `--disable-frame-rate-limit --disable-gpu-vsync`, no trace/profile overhead; 76-turn fixture, 243,344px scroll height):
  - Previous baseline (43 turns / 178 rows / 138k px): streaming **26.8fps**, whole post-send **37.1fps**.
  - Final optimized build (313 rows / 243k px — a larger transcript than the baseline): streaming **328.6fps average**, frame gaps **p50 1.2ms / p95 15.7ms / p99 17.1ms**; 133 of 652 frames exceeded 3.33ms, 13 exceeded 16.7ms, max 115.6ms; the 300–1000ms window averaged **283.8fps**; first-token wait 112fps and the host commit window about 38fps.
  - **Host-floor control** (all plugin motion off plus the same lazy offscreen rows, 289 rows): streaming still averages **424.5fps**, with 126 of 844 frames over 3.33ms and a ~95ms host long task. Even with zero plugin animation the host itself stalls 15–100ms on send commit, first token and per-chunk Markdown commits. Thus **“steady streaming ≥300fps average” is reached, while “zero dropped frames at every instant including host commits” is not achievable by the plugin alone**. The panel is 240/259Hz; 300fps is an uncapped render-loop capability metric, not a presentable refresh rate.
  - Backend independence: the long 145-chunk / 3459-character reply (~2.77s) completed in the local mock; **143 WebSocket data frames arrived during frontend rAF gaps >50ms** — the backend process and network were not blocked by frontend animation. Frontend stalls are browser main-thread/render work, not serialized backend requests.
- **Real-Web measurements (isolated DSH Web 0.3.0-rc.4):** CDP screencast during the
  default send runs at about **59.8 fps** with a max painted-frame gap of about **33 ms**. rAF
  sampling and a Chrome trace still show host-side stalls of about **80–130 ms** in the send
  commit, at the same magnitude with **all plugin motion off**; they are the host/software-render
  baseline, not a new animation class. The plugin removed whole-subtree overlay scans on the send
  commit, the composer RO feedback loop and the unnecessary queued-send bridge; the longest
  text-growth clip stall fell from 766ms to about 49ms. Raw traces and per-agent reports stay in
  the local ignored `Video/qa/motion-lab/` tree; headless software-raster rAF numbers are not
  presented as real-device FPS.
- The smooth follow runs only inside a live turn: one rAF, an analytic critically damped follower
  (ω=22.22 rad/s, same mean lag as τ=90ms), no layout reads. Displacement and velocity stay
  continuous, duplicate whole-pixel writes are skipped, and turn end clears both states before
  handing the viewport back.
- The plugin's own growth/fold animations use WAAPI or compositor layers with read-before-write event paths; the long-transcript offscreen-row lazy mode exists only while `data-dsm-lazy-live` is active and is cleared on session switch, turn completion or motion/reduced gate changes. Compositor reveal tracks are cancelled on detach, gestures, switches or motion gates, removing `transform` and `will-change` from both the column and the active row.
- **A normal send pays no diagnostics.** No 100ms sampler interval, no per-batch reason arrays, no
  synchronous `localStorage` write; those run only with the explicit debug flag. `stageTick` reads
  all due height measurements before its write loop.
- Overlay entrances are travel/scale only, never opacity through a glass ancestor; exit clones
  are capped at 600 nodes / media / glass; an entrance yields to a host animation and does not
  replay the same surface within 500ms.
- Most remaining long frames (80–130ms here) come from the host's commit/re-render and full-page
  layout, not from animation: motion fully on and fully off show the same stall distribution.
  Read/write separation, throttling and event-driven pinning keep the plugin's forced-layout count
  minimal.
- The send path is written to force **zero** layouts: the draft clone follows the card with a
  same-curve `translate` animation (it used to read two rectangles per frame, i.e. two forced layouts
  per frame for 280ms), the card observer uses its own `ResizeObserver` record instead of re-reading
  the box, the scroll handler stops recomputing "am I at the bottom" while a collapse owns the
  viewport, and the bridge spacer rides the same clock instead of being written from the observer
  every frame.
- The built-in sampler is off by default. Run `__dsmPerf.enable()` in the console, send a message,
  and read the timing table, layout-read counts, long-frame attribution and decision trace.
  `__dsmPerf.flush()` prints on demand; `__dsmPerf.disable()` stops it.
- The field decision ring (`dsh-better-ui-motion.diagnostic`) is a separate opt-in tool. In an
  isolated debugging session run `localStorage.setItem('dsh-better-ui-motion.debug','1')` and
  reload; remove the key afterwards. Do not leave collection running in a private conversation.

---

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
- A row's entrance is horizontal-only (6px). The vertical axis belongs to the growth curve; stacking
  both is what reads as a bounce.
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
Measured at **≤0.3ms** per callback, with a full turn's batching in the region of 1ms. Height writes
are rounded to whole pixels and skipped when the rounding did not change, and long transcripts are
never re-laid-out per frame (row measurement is throttled to 80ms, the floor comparison to 250ms).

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
(the console should say `[dsh-better-ui-motion] v1.3.2 active (19 controllers)`; no line means it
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
| `scripts/row-stage.cjs` | An empty row stays at 0px; once filled it grows `0,1,2,4,…,38` monotonically to its content height |
| `scripts/send-view.cjs` | The instant jump is refused and eased instead; `keep` does not move; a send always ends on the floor; an IME Enter during composition, legacy 229 or the `compositionend` tail never plays the send ghost, while a real Enter after the tail still does; the real editor is never hidden (focus stays), the card carries the ghost marker, the first input/composition/pointer reclaims the ghost without disturbing the reservation, and a bare modifier does not cancel it |
| `scripts/motion-physics.cjs` | Closed-form spring rest/overshoot/undershoot/timing, and the critically damped follower's zero initial velocity, no overshoot and velocity continuity across stacked steps (pure math, not a browser performance measurement) |
| `scripts/motion-hygiene.cjs` | Diagnostics disabled by default leave no storage writes or timers; composer glass pins its layers against stylesheet injection order, the IME guard covers flags, legacy keyCode, the closing tail and stale focusout; source-level gating and measurement-order invariants, tail-only disclosure pin lifetime/capture gesture/keyboard release, live-state reversal handoff, long-live lazy size-first/only-preseeded-rows/fast-path/380ms ghost clock (not a browser substitute) |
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
node scripts/row-stage.cjs      # row entrance, frame by frame; expect ROW_STAGE_OK first: 0 sliver: 0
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
`v1.3.2 module evaluated` line appears again in the console); a copy installed from GitHub or the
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
