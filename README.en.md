# dsh-better-UI&Motion

[中文](README.md) · [Changelog](CHANGELOG.md) · [Issues](https://github.com/GGbond553/dsh-better-UI-Motion/issues) · [Star the repo](https://github.com/GGbond553/dsh-better-UI-Motion)

**A motion layer that makes DeepSeek Harness feel alive.**

This is for people who build agent tools and care how the tool *feels*, not just what it does:
how an answer grows into place, how a menu arrives, how a send finishes. The plugin does not
reskin the app, change models, or touch conversation data. It replaces hard cuts with eased
transitions that have direction, rhythm and a settled end state.

> **Motion is the point.** The frosted composer and light rim are part of the package, but they are
> the surface, not the feature. The work went into the movement described below.

---

## Contents

- [What changes](#what-changes)
- [The motion, in detail](#the-motion-in-detail)
- [Why it feels smooth](#why-it-feels-smooth)
- [Install](#install)
- [Settings](#settings)
- [Tuning and turning it off](#tuning-and-turning-it-off)
- [Performance](#performance)
- [Compatibility and fallback](#compatibility-and-fallback)
- [Known limits](#known-limits)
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

Every duration is multiplied by a single scale setting; reducing system motion keeps the static
appearance and drops the animation.

---

## The motion, in detail

All durations below are what the current build actually runs. Every one is multiplied by
`--dsm-scale` (0.5–1.5 in Settings; 0 turns the whole layer off).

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
- The model-retry `<details>` is driven by the same curve; host-managed folds are left alone.

### 3. Sending is one timeline, not three animations

1. **Text lift (280ms):** the draft is cloned and slides up out of the card on
   `cubic-bezier(0.22,1,0.36,1)`. The clone follows the card's top edge with a second animation on
   the same curve instead of reading two rectangles per frame.
2. **Pin the card:** the input area is pinned at its pre-send height before commit, so the commit
   frame is never painted smaller.
3. **Wait for the draft to clear:** the host may clear the editor asynchronously. The plugin waits
   for the draft to actually become empty (800ms cap) before collapsing — this is the fix for the
   "input snaps" bug.
4. **One collapse (200ms), started after the commit is laid out.** The commit frame re-lays out the
   whole transcript (and on the first send of a session mounts the entire views subtree); a 200ms
   animation started inside it only gets two or three frames rendered. The pin holds the pre-send
   height, so waiting two frames is invisible.
5. **The spacer lives inside the seat, not above it.** The composer seat is the last flex item of the
   scroll content, its height is published as the host's inherited `--dsh-composer-height`, and the
   host observes it with two `ResizeObserver`s. Growing the spacer inside the seat keeps the seat's
   height constant for the whole animation, so that entire host chain — property recalc, transcript
   re-measure, scroll re-landing — stays quiet. The spacer moves out to the seat's parent in one step
   when the collapse settles, so the host pays exactly once.
6. **The send ends at the tail, and the send guarantees it.** When the reader was parked at the
   floor, the settlement puts the viewport on the floor *at that moment* (re-read every frame) on
   the same 420ms curve as the back-to-bottom button, so the new bubble is always fully visible.
   The reservation never touches the scroll position: the spacer already keeps the content height
   constant, and any "correction" of the host's follow reads to it as a reader gesture, so it stops
   following — which is exactly the "a slice of the bubble on a multi-line send, then no animation"
   bug.

### 4. A composer that responds

- Typing **only grows** the card (200ms); shrinking is left to the host, because animating it would
  first re-expand, then collapse — the three-flash effect.
- Height has exactly one owner at a time: send and typing are mutually exclusive.
- A 6px draft scrollbar appears only when content exceeds the cap, with a 4px hysteresis and a
  120ms throttle for the high-frequency `input` event.
- Switching to an approval card grows the seat upward over 220ms; shrinking only fades in over
  200ms, since collapsing would trap readers parked at the bottom.

### 5. Model switcher

- **Label swap:** each text span returns over 260ms from `opacity 0.12 + 5px up + 2.5px blur`, with
  25ms between spans; the chip itself springs back over 220ms.
- **Dropdown:** 230ms fade + 10px rise + 0.98 scale, anchored bottom-right.
- **Rows:** stagger by `min(index, 6) × 18ms`.
- **Check:** 340ms spring from 0.35 to 1.14 and back to 1.
- The reasoning-effort pane keeps the host's native presentation; no custom slider is drawn.

### 6. Overlay entrances and exits

| Overlay | Enter | Exit |
|---|---|---|
| Tooltip | 120ms 4px rise (no fade) | 150ms clone fade |
| Menu / listbox | 200ms 6px rise + 0.97 scale (no fade) | 150ms clone fade |
| Dialog / alertdialog | 260ms 10px rise + 0.96 scale (no fade) | 150ms clone fade |
| Settings panel / right panel | 220ms 10px shift (no fade) | 150ms clone fade |

Exits use a ghost clone: a fixed-position, `inert`, non-interactive copy of the unmounting node
animates out and is removed; panels above 600 descendants, containing media, or containing a
glass composer/bubble skip the clone.

### 7. Controls share one curve

Buttons, tabs, menu rows, inputs and links cross-fade hover/focus/press/state colours over
**130ms**, shadows and scale over **230ms**, and press settles at `scale 0.985` with a 130ms spring.
Zero-specificity `:where()` rules keep a component's own transition authoritative.
Prose only transitions **color** — font-size and line-height are layout properties, and animating
them would reflow the whole transcript.

### 8. Scroll, panels and session switching

- **Back to bottom:** a 420ms hand-written easeInOutCubic tween; wheel/touch cancels it so it never
  fights the reader.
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
- **Todo and dock panels:** 330ms height animation, one animation per element.
- **Session switch:** 240ms `translateY` on the compositor (no whole-tree fade), no reflow of long histories.

### 9. While the model writes: continuous follow, no stop at the floor

This is the core 1.1.0 fix. The host's own follow assigns `scrollTop` directly within 25px of the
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

After sending, a `Waiting for output` row breathes over 1400ms until output starts, a
context-injection row appears, or a review/analysis notice takes over; a 90-second cap cleans up.
It is inserted **only after the new bubble has been committed**, plus a beat (~160ms) so the
bubble plays its own entrance first: the order is always bubble → status, never a status row
placed under the previous message and then moved.

### 11. The whole table

| Surface | Duration | Curve / mechanism |
|---|---|---|
| Row entrance (first growth) | 320ms | `0.5 − 0.5·cos(πt)`, zero slope at both ends |
| Row growth (later) | 660ms calibrated | exponential rate law, written every frame |
| Send → scroll to the floor | 420ms | easeInOutCubic (the back-to-bottom curve) |
| Row horizontal settle | 220ms | `cubic-bezier(0.22,1,0.36,1)` |
| Disclosure open / close | 340 / 260ms | same, WAAPI |
| Draft text lift | 280ms | same |
| Composer collapse | 200ms | same (starts after the commit is laid out) |
| Composer typing growth | 200ms | same (grow only) |
| Control colour / scale | 130 / 230ms | `ease-soft` / `ease-spring` |
| Menu / dialog / tooltip enter | 200 / 260 / 120ms | `ease-out` |
| Menu ghost exit | 150ms | `ease-out` |
| Model label swap | 260ms (25ms stagger) | `ease-out` |
| Model dropdown / rows / check | 230 / 18ms / 340ms | `ease-out` / `ease-spring` |
| Live smooth follow | ~250ms settle | 90ms time constant, for the whole turn |
| Tail row keeps growing | 660ms calibrated | clamp retained until the turn ends |
| Back to bottom | 420ms | easeInOutCubic |
| Session switch | 240ms | `ease-out` (translate only, compositor) |
| Todo / dock panel | 330ms | `ease-out` |
| First-token pulse | 1400ms loop | `ease-in-out` |

---

## Why it feels smooth

Animation is easy; not jittering, not stuttering and not fighting the user is the hard part:

1. **Layout reads and writes are separated.** One batch reads every measurement, then writes; the
   growth phase writes height every 32ms and re-measures on an 80ms throttle. A send that used to
   queue 160 candidates at 40ms per frame now forces at most one layout per batch.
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

### 1. Plugin market (recommended)

Search for `dsh-better-UI&Motion` or `dsh-better-ui-motion` in the DeepSeek Harness plugin market
(dshmarket), install, then fully quit DSH and start it again.

> The market is driven by the [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
> catalog and the listing is under review. Until it lands, use option 2 or 3.

### 2. From GitHub

In DSH, open **Plugins → Add plugin** and paste:

```
https://github.com/GGbond553/dsh-better-UI-Motion
```

Or install the prebuilt package from a shell (avoids downloading the whole repository):

```bash
dsh plugin --profile desktop add https://github.com/GGbond553/dsh-better-UI-Motion/releases/download/v1.2.2/dsh-better-ui-motion-1.2.2.tgz
```

Fully quit and restart DSH (a page refresh is not enough). On the first start the console shows:

```
[dsh-better-ui-motion] v1.2.2 module evaluated
[dsh-better-ui-motion] v1.2.2 active (19 controllers)
```

### 3. Local directory

```bash
git clone https://github.com/GGbond553/dsh-better-UI-Motion.git
```

Then use **Plugins → Add plugin** and pick the directory, or pass the absolute path to
`plugin_manager` `install_bundle`.

### Update

Update from the market or re-run the add command. A full restart is required, as with install.

---

## Settings

Open **Settings → Plugins → 动效&UI** (the rail entry and the page title are both the product
name — the package name never appears in the UI). Every on/off is an Apple-style switch, and
"Advanced controls" is a disclosure: click the row and it expands, with the chevron turning.

| Setting | Default | Range | Effect |
|---|---|---|---|
| Motion master switch | On | On / Off | Stops all animation, keeps the static look |
| Motion scale | 1× | 0.5–1.5 | Multiplies every duration |
| Viewport on send | Glide to the bottom | Glide / Stay / Jump | What happens when you send from above the tail (below) |
| Conversation motion | On | On / Off | Row stage, send timeline, session switch |
| Disclosure heights | On | On / Off | Process groups, tool/reasoning cards, whole-turn fold |
| Menus and overlays | On | On / Off | Menu/dialog/tooltip enter and exit |
| Model switcher motion | On | On / Off | Label swap and dropdown stagger |
| Composer glass | On | On / Off | Off restores an opaque composer |
| Glass blur | 8px | 4–24 | Lower reveals more underneath |
| Glass opacity | 40% | 20–80 | Lower is more transparent |
| Rim sweep | On focus | Focus / Always / Off | Default sweeps once when the composer gains focus |
| Lazy rows (experimental) | Off | On / Off | Off-screen rows keep only a placeholder size |
| UI language | Follows DSH | 中文 / English | Settings copy follows Settings → General → Language immediately |

Changes apply immediately and persist. "Restore defaults" resets everything.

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

## Tuning and turning it off

- **Slower / faster:** the Motion scale setting, or `:root { --dsm-scale }` directly.
- **Everything off:** `--dsm-scale: 0`, or the master switch.
- **Only the material off:** turn off Composer glass; motion stays.
- **OS level:** enabling Reduce motion keeps the static appearance and drops animation.
- Disabling the bundle removes the stylesheet, markers and listeners; the stock UI returns.

---

## Performance

- The plugin's own callbacks measure **≤0.3ms**; a full turn of row-stage batches costs 2.6–6.8ms.
- The smooth follow only runs inside a live turn: one rAF write on a 90ms time constant, no
  layout reads, one write per frame, stopped and handed back to the host at turn end.
- Overlay entrances are travel/scale only, never opacity through a glass ancestor; exit clones
  are capped at 600 nodes / media / glass; an entrance yields to a host animation and does not
  replay the same surface within 500ms.
- Most of the remaining long frames (70–200ms) come from React re-renders and full-page layout, not
  from the plugin; read/write separation, throttling and event-driven pinning keep the forced layout
  count minimal.
- The send path is written to force **zero** layouts: the draft clone follows the card with a
  same-curve `translate` animation (it used to read two rectangles per frame, i.e. two forced layouts
  per frame for 280ms), the card observer uses its own `ResizeObserver` record instead of re-reading
  the box, the scroll handler stops recomputing "am I at the bottom" while a collapse owns the
  viewport, and the bridge spacer rides the same clock instead of being written from the observer
  every frame.
- The built-in sampler is off by default. Run `__dsmPerf.enable()` in the console, send a message,
  and read the timing table, layout-read counts, long-frame attribution and decision trace.
  `__dsmPerf.flush()` prints on demand; `__dsmPerf.disable()` stops it.

---

## Compatibility and fallback

- Targets the DeepSeek Harness web client and locates elements only through published contracts
  (`data-*`, `role`, `aria-*`), never hashed class names.
- If a future host renames a structure, that surface degrades to "no animation" without errors or
  layout damage.
- Audited against DeepSeek Harness **0.3.0**: module registration, the `ctx.slots` / `ctx.locale`
  surfaces and every `data-*` contract this plugin uses are unchanged. 0.3.0 turned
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
node scripts/smoke-apply.cjs    # DOM shim smoke test; expect SMOKE_OK effects: 18 disposers: 18
node scripts/resource-count.cjs # observer/listener counts
```

`client.js` is a single client module (the host loads one entry, so it cannot be split into several
files); `index.js` is an empty Host half. The stylesheet lives in `§0`; controllers are grouped in
`§1–§9`.

After a change, verify in a real DSH with a **full quit and restart** — a page refresh can hit the
Electron-cached index and invalidate the plugin's boot revision.

---

## License

[MIT](LICENSE) © 2026 GGBbond553

Not affiliated with DeepSeek. The plugin only changes presentation; it sends and collects no
conversation data.
