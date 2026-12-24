/**
 * dsh-better-UI&Motion — Client half.
 *
 * One lazy client module: a stylesheet plus a set of independent controllers,
 * every one owned by its own `ctx.effect` and returning a disposer.
 *
 * Layout of this file (search for the §-banners):
 *   § 0  Stylesheet          — tokens and static CSS (no JS state)
 *   § 1  Shared primitives   — capability guards, motion switches, helpers
 *   § 2  Settings layer      — pure store (read/sanitize/apply) + page
 *   § 3  Disclosure          — process groups, tool cards, context rows, turns
 *   § 4  Model switcher      — trigger/menu marking, label swap, effort pane
 *   § 5  Composer            — glass seat, header glass, approval morph
 *   § 6  Send timeline       — card height, send bridge, flow scroll reveal
 *   § 7  Overlays & chrome   — exit ghosts, todo/dock heights, back-to-bottom
 *   § 8  Streaming reveal    — paragraph catch-up manager, first-token hint
 *   § 9  Module entry        — `apply()` wiring every controller
 *
 * Invariants every controller must keep:
 *   - Guard capabilities (WAAPI, ResizeObserver, rAF, matchMedia) BEFORE
 *     attaching any listener, so a mid-install throw cannot leak a half-built
 *     controller (the wrapper in `apply()` can only dispose what the
 *     installer managed to return).
 *   - Every timer / frame / observer / listener is tracked and released in
 *     the disposer; every WAAPI animation cleans up on BOTH `onfinish` and
 *     `oncancel`.
 *   - Retrying locators are capped; a surface that never mounts must not
 *     poll forever. Handlers that can re-enter a binder reset its budget.
 *   - Selectors use only DOM contracts the host publishes (`data-*`, `role`,
 *     `aria-*`); a renamed contract degrades to "no animation".
 *   - Nothing here writes layout the host measures (row boxes, toolbars): the
 *     only layout property this module touches is the height it explicitly
 *     owns (composer card, todo/dock panels, approval seat).
 */
window.__ModuleLoader__.load({
  id: 'dsh-better-ui-motion',
  factory(require) {
    const STYLE_ID = 'dsh-flow-motion-styles'

    /* ------------------------------------------------------------------ *
     * Real spring tokens (independent implementation, closed-form damped
     * harmonic oscillator).
     *
     * The older "spring" cubic-bezier could only overshoot once and then
     * jump to its endpoint. A damped spring has a frequency, a decay
     * envelope and real oscillations. We keep that physics out of the
     * frame loop: solve it once here, sample the displacement into CSS
     * `linear()` keys, and let CSS transitions / WAAPI do the playback.
     *
     *   m·x'' + c·x' + k·x = 0,   x(0) = 1 (one unit from rest at target)
     *
     * `tap` is a quick, nearly settled control response. `pop` is a
     * lighter-damped accent reserved for confirmations and arriving CTAs.
     * Both share the same stiffness so they feel like one material.
     * Browsers without linear() keep the previous cubic-bezier fallback.
     * ------------------------------------------------------------------ */
    const SPRING_FALLBACK = 'cubic-bezier(0.34, 1.32, 0.64, 1)'

    function springEasing(stiffness, damping, mass = 1, samples = 48, tolerance = 0.001) {
      const m = Math.max(1e-6, mass)
      const k = Math.max(1e-6, stiffness)
      const c = Math.max(0, damping)
      const omega = Math.sqrt(k / m)
      const zeta = c / (2 * Math.sqrt(k * m))
      let progressAt
      if (zeta < 0.999999) {
        const damped = omega * Math.sqrt(1 - zeta * zeta)
        const decay = zeta * omega
        progressAt = t => {
          const displacement = Math.exp(-decay * t)
            * (Math.cos(damped * t) + (decay / damped) * Math.sin(damped * t))
          return 1 - displacement
        }
      } else if (zeta < 1.000001) {
        progressAt = t => {
          const envelope = Math.exp(-omega * t)
          return 1 - envelope * (1 + omega * t)
        }
      } else {
        const root = Math.sqrt(zeta * zeta - 1)
        const r1 = -omega * (zeta - root)
        const r2 = -omega * (zeta + root)
        const a = r2 / (r2 - r1)
        const b = -r1 / (r2 - r1)
        progressAt = t => 1 - (a * Math.exp(r1 * t) + b * Math.exp(r2 * t))
      }
      // Underdamped envelope exp(-zeta*omega*t) is below tolerance here.
      const settleSeconds = -Math.log(Math.max(1e-6, tolerance)) / Math.max(1e-6, zeta * omega)
      const stops = []
      for (let i = 0; i <= samples; i += 1) {
        const progress = i / samples
        let value = i === 0 ? 0 : i === samples ? 1 : progressAt(progress * settleSeconds)
        if (Math.abs(value) < 5e-6) value = 0
        if (Math.abs(value - 1) < 5e-6) value = 1
        stops.push(`${Number(value.toFixed(5))} ${Number((100 * progress).toFixed(4))}%`)
      }
      return {
        timing: `linear(${stops.join(', ')})`,
        millis: Math.max(10, Math.round(settleSeconds * 100) * 10),
        zeta,
        overshoot: zeta < 1
          ? Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta)) - 1
          : 0,
      }
    }

    const SPRING_TAP = springEasing(420, 32, 1)
    const SPRING_POP = springEasing(420, 24, 1)
    const HAS_CSS_SPRING = (() => {
      try {
        return typeof globalThis.CSS === 'object'
          && typeof globalThis.CSS.supports === 'function'
          && globalThis.CSS.supports('animation-timing-function', 'linear(0, 1)')
      } catch { return false }
    })()
    const springTiming = spring => (HAS_CSS_SPRING ? spring.timing : SPRING_FALLBACK)

    const CSS = `
/* ==========================================================================
   Tokens
   ------------------------------------------------------------------------
   Every duration is multiplied by --dsm-scale, so setting it to 0 turns the
   whole layer off (for example \`.dsh-motion-off { --dsm-scale: 0 }\`).
   ========================================================================== */
:root {
  --dsm-scale: 1;
  --dsm-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --dsm-ease-soft: cubic-bezier(0.32, 0.72, 0, 1);
  --dsm-ease-spring: ${SPRING_FALLBACK};
  --dsm-ease-spring-tap: ${SPRING_FALLBACK};
  --dsm-ease-in-out: cubic-bezier(0.76, 0, 0.24, 1);
  --dsm-t-1: calc(130ms * var(--dsm-scale));
  --dsm-t-2: calc(230ms * var(--dsm-scale));
  --dsm-t-spring: var(--dsm-t-1);
  --dsm-t-spring-tap: var(--dsm-t-1);
  /* Release lands on the tap spring. :active swaps these two to the quick
     non-overshooting press curve, so contact still feels immediate. */
  --dsm-press-duration: var(--dsm-t-spring-tap);
  --dsm-press-ease: var(--dsm-ease-spring-tap);
  --dsm-blur: 8px;
  /* Must match SETTINGS_DEFAULTS.saturate (130). */
  --dsm-saturate: 130%;
  /* Must match SETTINGS_DEFAULTS (alpha 40, dark derived at 80%). The settings
     store overwrites these inline on <html>; the tokens here are the fallback
     for the brief before JS runs. */
  --dsm-glass-alpha: 40%;
  --dsm-glass-alpha-dark: 32%;
  /* User question bubbles: the host bubble hue at a denser fill so the glass
     stays legible. applySettings overwrites this from the opacity setting. */
  --dsm-bubble-fill: 70%;
}

/* Real damped-spring tokens, generated once above from the closed-form
   solution. Older engines keep the cubic-bezier aliases in :root. */
@supports (animation-timing-function: linear(0, 1)) {
  :root {
    --dsm-ease-spring: ${SPRING_POP.timing};
    --dsm-ease-spring-tap: ${SPRING_TAP.timing};
    --dsm-t-spring: calc(${SPRING_POP.millis}ms * var(--dsm-scale));
    --dsm-t-spring-tap: calc(${SPRING_TAP.millis}ms * var(--dsm-scale));
  }
}

/* ==========================================================================
   Type rendering (static: no motion required for these)
   ========================================================================== */
:is([data-chat-flow], [data-slot="conversation.chat.flow"]) {
  font-kerning: normal;
  font-variant-ligatures: common-ligatures contextual;
  text-rendering: optimizeLegibility;
}

:is([data-chat-flow], [data-slot="conversation.chat.flow"]) :is(p, li, blockquote, td, th) {
  text-wrap: pretty;
}

:is([data-chat-flow], [data-slot="conversation.chat.flow"]) :is(h1, h2, h3, h4, h5, h6) {
  text-wrap: balance;
}

:is([data-chat-flow], [data-slot="conversation.chat.flow"]) :is(pre, code, kbd, samp) {
  font-variant-ligatures: none;
  font-feature-settings: "liga" 0, "calt" 0;
}

/* ==========================================================================
   Motion
   ========================================================================== */
@media (prefers-reduced-motion: no-preference) {

  /* --- Keyframes ------------------------------------------------------- */
  /* Only the text-block settle remains live. Row/group-header/prose entrance
     keyframes were removed on purpose: the kill block near the settings rules
     (animation: none !important on row seats) is the contract, and new rows
     are revealed by scrolling, not by element entrances. Keeping dead rules
     around them only invited a repaint cascade on every inserted node. */
  /* Type size and prose colour ease instead of jumping: changing the font-size
     preference or the theme re-settles the transcript on one curve. */
  [data-chat-flow-kind="assistant-step"]
    :is(p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, code, table, td, th) {
    /* Colour only: font-size and line-height are layout properties, and
       transitioning them reflows the whole transcript on every theme or
       type-size change. */
    transition: color var(--dsm-t-2) var(--dsm-ease-soft);
  }

  /* Inner block entrances were removed with the CSS keyframes: the row
     entrance and the streaming reveal already carry the motion, and a
     keyframe here replayed whenever the app re-rendered a tool card. */

  /* --- Streaming caret -------------------------------------------------
     Removed: the blinking caret read as a typewriter effect. The stream is
     left completely unanimated; only the settled block keeps its entrance. */

  /* --- Tool cards ------------------------------------------------------ */
  /* Lifecycle colours and icon fills cross-fade, and disclosure chevrons keep
     one timing across the card. Opacity and layout stay with the app. */
  [data-chat-call-id] :is(svg, span, button) {
    transition:
      color var(--dsm-t-2) var(--dsm-ease-soft),
      background-color var(--dsm-t-2) var(--dsm-ease-soft),
      border-color var(--dsm-t-2) var(--dsm-ease-soft),
      fill var(--dsm-t-2) var(--dsm-ease-soft),
      transform var(--dsm-t-2) var(--dsm-ease-soft),
      scale var(--dsm-press-duration) var(--dsm-press-ease);
  }

  [data-chat-call-id] :is(button, summary, [role="button"]):active {
    --dsm-press-duration: var(--dsm-t-1);
    --dsm-press-ease: var(--dsm-ease-soft);
    scale: 0.985;
  }

  /* --- Process group header -------------------------------------------- */
  [data-step-process] > div > button {
    transition:
      color var(--dsm-t-1) var(--dsm-ease-soft),
      background-color var(--dsm-t-2) var(--dsm-ease-soft),
      transform var(--dsm-t-2) var(--dsm-ease-soft),
      scale var(--dsm-press-duration) var(--dsm-press-ease);
  }

  [data-step-process] > div > button:active {
    --dsm-press-duration: var(--dsm-t-1);
    --dsm-press-ease: var(--dsm-ease-soft);
    scale: 0.99;
  }

  /* --- Controls and prose links ---------------------------------------- */
  :is(
    [data-chat-flow],
    [data-slot="conversation.chat.flow"],
    [data-slot="conversation.composer.bar"]
  ) :is(button, summary, [role="button"]) {
    transition:
      color var(--dsm-t-1) var(--dsm-ease-soft),
      background-color var(--dsm-t-2) var(--dsm-ease-soft),
      border-color var(--dsm-t-2) var(--dsm-ease-soft),
      transform var(--dsm-t-2) var(--dsm-ease-soft),
      scale var(--dsm-press-duration) var(--dsm-press-ease);
  }

  :is(
    [data-chat-flow],
    [data-slot="conversation.chat.flow"],
    [data-slot="conversation.composer.bar"]
  ) :is(button, [role="button"]):active {
    --dsm-press-duration: var(--dsm-t-1);
    --dsm-press-ease: var(--dsm-ease-soft);
    scale: 0.982;
  }

  :is([data-chat-flow], [data-slot="conversation.chat.flow"]) a {
    transition:
      color var(--dsm-t-1) var(--dsm-ease-soft),
      text-decoration-color var(--dsm-t-1) var(--dsm-ease-soft),
      text-underline-offset var(--dsm-t-1) var(--dsm-ease-soft);
  }
}

/* ==========================================================================
   App motion base
   ------------------------------------------------------------------------
   One easing layer for the app's controls and overlay surfaces. :where()
   keeps it at zero specificity, so a component's own rules always win and
   this layer only fills what would otherwise switch instantly.
   ========================================================================== */

/* ==========================================================================
   Composer glass
   ------------------------------------------------------------------------
   The composer card becomes a translucent frosted surface with a light rim.
   The composer seat paints an opaque fade over the transcript by default;
   softening it lets the backdrop blur sample the conversation instead of a
   flat color. The card is the only element that paints glass, so the dock and
   the rest of the footer keep their own surface.
   ========================================================================== */
/* The composer seat paints an opaque fade over the transcript. The app marks
   it with the data-composer-seat attribute; soften that layer so the card's
   blur samples the conversation instead of a flat color. */
[data-composer-seat],
[data-dsm-composer-seat] {
  background: linear-gradient(
    180deg,
    transparent 0px,
    color-mix(in srgb, var(--dsw-alias-bg-base) 26%, transparent) 100%
  ) !important;
}

[data-composer-card] {
  /* Containing block for the ::before rim (position:absolute inset:0). Without
     this the rim anchors to the nearest positioned ancestor when the host
     card is static. */
  position: relative;
  /* Tighter seam between the draft area and the toolbar row. */
  gap: 2px;
  /* The host's card class has the same specificity and may be injected after
     this bundle's immediately-loaded stylesheet. Without !important the host's
     opaque 'background' / 'box-shadow' shorthand wins whenever the card is not
     focused (the unfocused light-theme rule was the one it beat), while the
     more specific dark and :focus-within rules survived. Pin every glass layer
     so injection order cannot silently turn the material off. */
  background-color: color-mix(in srgb, var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base)) var(--dsm-glass-alpha, 40%), transparent) !important;
  background-image:
    radial-gradient(120% 90% at 50% -40%, rgba(255, 255, 255, 0.16), transparent 58%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.07), transparent 22%, rgba(0, 0, 0, 0.10) 100%) !important;
  -webkit-backdrop-filter: blur(var(--dsm-blur, 8px)) saturate(var(--dsm-saturate, 130%)) !important;
  backdrop-filter: blur(var(--dsm-blur, 8px)) saturate(var(--dsm-saturate, 130%)) !important;
  box-shadow:
    var(--dsw-elevation-soft),
    inset 0 1px 0 rgba(255, 255, 255, 0.18),
    inset 0 0 0 1px rgba(255, 255, 255, 0.05),
    inset 0 -14px 30px -22px rgba(0, 0, 0, 0.6),
    0 30px 80px -30px rgba(0, 0, 0, 0.65) !important;
}

/* Host dark marker is data-ds-dark-theme (verified in the installed build);
   the former body[data-theme='dark'] selector never matched and is gone. */
body[data-ds-dark-theme] [data-composer-card] {
  background-color: color-mix(in srgb, var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base)) var(--dsm-glass-alpha-dark, 32%), transparent) !important;
}

[data-composer-card]:focus-within {
  background-color: color-mix(in srgb, var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base)) calc(var(--dsm-glass-alpha, 40%) + 6%), transparent) !important;
}

/* Monochrome liquid-glass rim: one directional hairline of light along the
   upper edge, fading to a faint seam lower down. No brand tint, one pixel. */
[data-composer-card]::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1px;
  box-shadow: inset 0 0 0 1px transparent;
  background-image: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.46) 0%,
    rgba(255, 255, 255, 0.08) 22%,
    rgba(255, 255, 255, 0.02) 50%,
    rgba(255, 255, 255, 0.18) 78%,
    rgba(255, 255, 255, 0.06) 100%
  );
  background-size: 240% 100%;
  background-position: 0% 50%;
  -webkit-mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  mask-composite: exclude;
  opacity: 0.9;
  pointer-events: none;
}

body:not([data-ds-dark-theme]) [data-composer-card]::before {
  background-image: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.7) 0%,
    rgba(0, 0, 0, 0.05) 22%,
    rgba(0, 0, 0, 0.02) 50%,
    rgba(255, 255, 255, 0.42) 78%,
    rgba(0, 0, 0, 0.04) 100%
  );
}

/* ==========================================================================
   User message glass — the question bubbles
   ------------------------------------------------------------------------
   The host marks the user's question bubble with [data-message-bubble]
   (dsh-client-ui-primitives UserMessageBubble), so the material never depends
   on a hashed class. Earlier builds mixed the bubble down to a near-neutral
   tint that read as plain paper; this one keeps the host's own bubble hue at
   a slightly denser fill than the composer and layers liquid-glass depth:
     · tinted translucent body (--dsm-bubble-fill, derived from the opacity
       setting in applySettings) over a backdrop blur + saturation;
     · a diagonal specular sheen, a white inner top light and a cool inner
       refraction shadow;
     · a 1px light rim (::before) riding the host's own border radius.
   Declarations the host's ._xxx_bubble class also sets are !important so
   injected order cannot decide whether the glass exists. The glass switch
   removes fill, filters, sheen and rim together and restores the stock
   opaque bubble.
   ========================================================================== */
[data-message-bubble] {
  position: relative;
  background-color: color-mix(in srgb, var(--dsw-specific-bubble, var(--dsw-static-deepseek-50, rgb(237, 243, 254))) var(--dsm-bubble-fill, 70%), transparent) !important;
  background-image:
    radial-gradient(130% 120% at 8% 0%, rgba(255, 255, 255, 0.78) 0%, rgba(255, 255, 255, 0) 54%),
    linear-gradient(135deg, rgba(255, 255, 255, 0.34) 0%, rgba(255, 255, 255, 0.02) 38%, rgba(65, 118, 230, 0.10) 100%) !important;
  -webkit-backdrop-filter: blur(var(--dsm-blur, 8px)) saturate(var(--dsm-saturate, 130%)) !important;
  backdrop-filter: blur(var(--dsm-blur, 8px)) saturate(var(--dsm-saturate, 130%)) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.92),
    inset 0 0 0 1px rgba(255, 255, 255, 0.42),
    inset 0 12px 20px -16px rgba(255, 255, 255, 0.9),
    inset 0 -12px 22px -16px rgba(65, 118, 230, 0.30),
    0 12px 28px -18px rgba(65, 118, 230, 0.46),
    0 2px 6px -4px rgba(40, 60, 120, 0.18) !important;
}

body[data-ds-dark-theme] [data-message-bubble] {
  background-color: color-mix(in srgb, var(--dsw-specific-bubble, rgb(44, 44, 46)) var(--dsm-bubble-fill, 70%), transparent) !important;
  background-image:
    radial-gradient(130% 120% at 8% 0%, rgba(160, 190, 255, 0.22) 0%, rgba(160, 190, 255, 0) 52%),
    linear-gradient(135deg, rgba(140, 170, 255, 0.20) 0%, rgba(120, 160, 255, 0.03) 42%, rgba(65, 118, 230, 0.16) 100%) !important;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.20),
    inset 0 0 0 1px rgba(255, 255, 255, 0.07),
    inset 0 12px 24px -18px rgba(170, 200, 255, 0.32),
    inset 0 -14px 24px -18px rgba(65, 118, 230, 0.42),
    0 18px 40px -24px rgba(0, 0, 0, 0.78) !important;
}

/* The one-pixel rim the composer card draws, tinted cool where the bubble
   refracts the light. pointer-events pass straight through to text selection. */
[data-message-bubble]::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1px;
  background-image: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.96) 0%,
    rgba(255, 255, 255, 0.24) 18%,
    rgba(65, 118, 230, 0.08) 42%,
    rgba(255, 255, 255, 0.26) 68%,
    rgba(255, 255, 255, 0.84) 100%
  );
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  mask-composite: exclude;
  opacity: 1;
  pointer-events: none;
}

body[data-ds-dark-theme] [data-message-bubble]::before {
  background-image: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.58) 0%,
    rgba(170, 200, 255, 0.16) 22%,
    rgba(255, 255, 255, 0.05) 48%,
    rgba(150, 185, 255, 0.26) 76%,
    rgba(255, 255, 255, 0.42) 100%
  );
}

html[data-dsm-glass='off'] [data-message-bubble] {
  background-color: var(--dsw-specific-bubble) !important;
  background-image: none !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
  box-shadow: none !important;
}

html[data-dsm-glass='off'] [data-message-bubble]::before {
  content: none !important;
}

/* ==========================================================================
   Conversation header glass
   ------------------------------------------------------------------------
   The host renders exactly one header[data-window-drag]: the conversation
   column header (title row + tabs). It is a flex child, so it reserves 76px
   and the transcript starts below it — painting it translucent would only
   sample the column's flat background. To let the transcript show through the
   way the composer does, the header is lifted out of flow, overlaid on the
   column, and the scroll body gains a matching top padding so rows travel
   *under* the glass and stay visible above it.

   Degradation: without :has() or backdrop-filter the rules are dropped and
   the header stays exactly as the host laid it out.
   ========================================================================== */
div[data-phase]:has(header[data-window-drag]) {
  /* Positioning context the lifted header anchors to. The host already sets
     position: relative here; repeating it keeps the rule self-contained. */
  position: relative;
}

/* Descendant matching, not the direct-child combinator: a slot may wrap the
   header in one element, and the rule must not silently disappear if it does.
   The host renders exactly one [data-window-drag] in the whole document.

   Light theme paints no black at all: the bar is the glass fill plus a faint
   white lift at the bottom edge. The dark theme keeps the heavy scrim below
   (50% at the top, gone by ~72%), because black over a dark surface reads as
   depth instead of a shadow. The host's 0.5px divider is removed in both. */
div[data-phase='active']:has(header[data-window-drag]) header[data-window-drag] {
  position: absolute;
  inset: 0 0 auto 0;
  z-index: 30;
  background-color: color-mix(in srgb, var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base)) var(--dsm-glass-alpha, 40%), transparent);
  background-image:
    linear-gradient(
      180deg,
      transparent 0%,
      transparent 74%,
      color-mix(in srgb, #fff 6%, transparent) 100%
    ),
    linear-gradient(180deg, rgba(255, 255, 255, 0.05), transparent 86%);
  -webkit-backdrop-filter: blur(var(--dsm-blur, 8px)) saturate(var(--dsm-saturate, 130%));
  backdrop-filter: blur(var(--dsm-blur, 8px)) saturate(var(--dsm-saturate, 130%));
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  /* No seam between the lifted header and the transcript. */
  border-bottom: none;
  transition:
    background-color var(--dsm-t-2) var(--dsm-ease-soft),
    box-shadow var(--dsm-t-2) var(--dsm-ease-soft);
}

/* Dark theme keeps the heavy top scrim. */
body[data-ds-dark-theme] div[data-phase='active']:has(header[data-window-drag]) header[data-window-drag] {
  background-image:
    linear-gradient(
      180deg,
      color-mix(in srgb, #000 50%, transparent) 0%,
      color-mix(in srgb, #000 22%, transparent) 34%,
      transparent 72%,
      color-mix(in srgb, #fff 5%, transparent) 100%
    ),
    linear-gradient(180deg, rgba(255, 255, 255, 0.05), transparent 86%);
}

/* Keep the first rows clear of the lifted header. The height is measured by
   the header controller and published as --dsm-header-h; 76px is the host's
   own minimum, so the fallback matches before JS runs. */
div[data-phase='active']:has(header[data-window-drag]) [data-conversation-scroll] {
  padding-top: var(--dsm-header-h, 76px);
}

/* The glass switch owns both surfaces. */
html[data-dsm-glass='off'] div[data-phase]:has(header[data-window-drag]) header[data-window-drag] {
  background-color: var(--dsw-alias-bg-base) !important;
  background-image: none !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
  box-shadow: none !important;
}

/* Model-retry rows are a native <details>; the controller animates the height,
   so the details box must clip while it runs. Idle state is untouched. */
[data-chat-flow-kind='model-retry'] details[data-dsm-animating] {
  overflow: hidden;
}

/* ==========================================================================
   Model switcher
   ------------------------------------------------------------------------
   Controlled by the client controller: it marks the composer trigger and the
   portaled dropdown with data-dsm-model-trigger / data-dsm-model-menu, so the
   styles do not depend on the package's internal style variable.
   ========================================================================== */
[data-dsm-model-menu] {
  border-radius: 14px;
}

[data-dsm-model-menu] :is([role="menuitem"], [role="menuitemradio"]) {
  border-radius: 9px;
}

[data-dsm-model-menu] [role="menuitemradio"][aria-checked="true"] {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent);
}

[data-dsm-model-menu] [role="menuitemradio"][aria-checked="true"]:hover,
[data-dsm-model-menu] [role="menuitemradio"][aria-checked="true"][data-highlighted] {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);
}

[data-dsm-model-menu] [role="menuitemradio"][aria-checked="true"] > span:last-child svg {
  color: var(--dsw-alias-brand-primary);
}

[data-dsm-model-menu] :has(> [role="searchbox"]) {
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2);
}

[data-dsm-model-menu] :has(> [role="searchbox"]:focus) {
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 34%, transparent);
}

/* Reasoning effort: host-native presentation restored (see MEMORY §三). The
   controller only marks the track, which the overlay ghosts read to tell a
   menu that stays open after a pick from one that closes. A thumb left behind
   by an older generation is still suppressed so it can never paint. */

[data-dsm-effort-thumb] {
  display: none !important;
}

/* ==========================================================================
   Composer statistics row
   ------------------------------------------------------------------------
   The row under the composer card (turn/step counters, tokens, cache hit and
   the context meter) rides the transcript; without a surface its tiny values
   become unreadable when context scrolls behind it. One frosted pill wraps the
   whole row, so the entries stay merged instead of splitting per control.
   ========================================================================== */
[data-composer-dock]:not(:empty) {
  box-sizing: border-box;
  /* 7px above the card; the composer root already pads 4px below, so 3px here
     makes the visible gap equal on both sides. */
  margin: 13px 0 3px;
  padding: 0 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base)) 74%, transparent);
  -webkit-backdrop-filter: blur(10px) saturate(140%);
  backdrop-filter: blur(10px) saturate(140%);
  box-shadow:
    0 0 0 0.5px var(--dsw-alias-border-l1),
    inset 0 1px 0 rgba(255, 255, 255, 0.18),
    0 6px 18px -12px rgba(0, 0, 0, 0.45);
}

/* Staged playback: the element is the box.  keeps the box
   unscrollable and scrollbar-free while scrollHeight still reports the full
   laid-out content; the mask band is driven by --dsm-stage-fade (px), which
   the controller ramps in over 150ms and retires over 220ms once the box has
   reached its content height. */
/* Clip with a mask, never with overflow: the stage must not create a block
   formatting context. An overflow value other than visible stops the element's
   children from collapsing their top margin through it, so the box measures
   differently while staged and every removal of the attribute would shift the
   row by that margin — the jump this avoids. A mask that covers exactly the
   border box (no-repeat, 100% 100%) clips the same way without touching
   layout. */
/* Visual follow: the host keeps the real scroll at the tail, this layer
   shifts the rows/column down by the distance just scrolled and eases it
   back to zero. Used only when the flow itself has no box (display:contents). */
[data-dsm-flow-glide] > * {
  translate: 0 var(--dsm-flow-glide, 0px);
}

[data-dsm-staged] {
  /* The clamp is a max-height, so only the border box is held. A flex item's
     automatic minimum size is content-based; without this it could floor the
     row back to its content height and defeat the clamp entirely. */
  min-height: 0;
  /* The row's flow gap is a margin-top, and the host transitions it over 160ms
     while a turn is live. The controller writes that margin every pass, so the
     transition has to be off or every frame of the growth is re-smoothed into a
     160ms lag — the drift that reads as the transcript moving on its own. */
  transition: none !important;
}

[data-dsm-reserve] {
  transition: none !important;
}

/* The bottom fade band is attached only while the band is actually painted.
   A permanent mask forced every growth/measurement frame to re-evaluate and
   repaint the mask; at zero band the gradient is a no-op visually. */
[data-dsm-staged][data-dsm-stage-band] {
  -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - var(--dsm-stage-fade, 0px)), transparent 100%);
  mask-image: linear-gradient(to bottom, #000 calc(100% - var(--dsm-stage-fade, 0px)), transparent 100%);
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-size: 100% 100%;
  mask-size: 100% 100%;
}

/* The draft has no scrollbar at all until it actually overflows its height
   cap; the controller sets data-dsm-draft-scrolls at exactly that moment, so
   the bar never appears (and never reserves room) while the text fits. */
[data-composer-card] [data-input-scroll] {
  scrollbar-width: none;
  /* Reserve the bar's column at all times: showing or hiding it must never
     change the text width, or the draft re-wraps, the card resizes and the
     height animation restarts — the bounce this fixes. */
  scrollbar-gutter: stable;
}

[data-composer-card] [data-input-scroll]::-webkit-scrollbar {
  display: none;
}

[data-composer-card][data-dsm-draft-scrolls] [data-input-scroll] {
  scrollbar-width: thin;
  scrollbar-color: var(--dsw-alias-scrollbar-bg-l2, rgba(128, 128, 128, 0.4)) transparent;
}

[data-composer-card][data-dsm-draft-scrolls] [data-input-scroll]::-webkit-scrollbar {
  display: block;
  width: 6px;
  height: 6px;
}

[data-composer-card][data-dsm-draft-scrolls] [data-input-scroll]::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-scrollbar-bg-l2, rgba(128, 128, 128, 0.4));
  border-radius: 999px;
}

[data-composer-card][data-dsm-draft-scrolls] [data-input-scroll]::-webkit-scrollbar-track {
  background: transparent;
}

/* While the outgoing draft rides its ghost, the real editor stays in the
   focus and keyboard path (visibility:hidden would blur it), but paints no
   glyphs and hides its caret. The host placeholder is a sibling of the
   editor, so without this it shows through underneath the lifted copy as
   soon as the host clears the draft. Both return when the marker goes. */
[data-composer-card][data-dsm-send-ghost] [contenteditable="true"] {
  color: transparent !important;
  -webkit-text-fill-color: transparent !important;
  caret-color: transparent !important;
}

[data-composer-card][data-dsm-send-ghost] [data-composer-placeholder] {
  visibility: hidden !important;
}

body[data-ds-dark-theme] [data-composer-dock]:not(:empty) {
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base)) 80%, transparent);
}

/* ==========================================================================
   Settings switches
   ------------------------------------------------------------------------
   The settings page writes data attributes and custom properties here; each
   feature can be turned off without uninstalling the bundle.
   ========================================================================== */
html[data-dsm-glass='off'] [data-composer-card] {
  background: var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-1)) !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
  box-shadow: var(--dsw-elevation-soft) !important;
}

html[data-dsm-glass='off'] [data-composer-card]::before {
  content: none !important;
}

html[data-dsm-glass='off'] [data-composer-seat],
html[data-dsm-glass='off'] [data-dsm-composer-seat] {
  background: var(--dsw-alias-bg-base) !important;
}

html[data-dsm-glass='off'] [data-composer-dock]:not(:empty) {
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base)) !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
}

html[data-dsm-motion='off'] {
  --dsm-scale: 0;
}

/* The scale token zeroes every scaled duration, but these two loops and the
   entrance do not use it in the same way: stop them explicitly so the switch
   really means "no motion". */
html[data-dsm-motion='off'] [data-dsm-first-token],
html[data-dsm-motion='off'] [data-composer-card]::before {
  animation: none !important;
}

html[data-dsm-overlays='off'] :where(
    [role="menu"],
    [role="listbox"],
    [role="dialog"],
    [role="alertdialog"],
    [role="tooltip"],
    [data-dsm-model-menu]
  ) {
  animation: none !important;
}

html[data-dsm-model='off'] [data-dsm-model-menu],
html[data-dsm-model='off'] [data-dsm-model-menu] * {
  animation: none !important;
}

html[data-dsm-chat='off'] [data-dsm-first-token] {
  animation: none !important;
}

/* disclosures=off is enforced in JS (the disclosure controller returns early);
   row entrances are already unconditionally killed below, so no CSS rule here. */

/* Experimental lazy rows: the browser keeps an intrinsic placeholder for rows
   outside the viewport and renders them when they scroll back in. The auto
   keyword remembers each row's last rendered size, so heights do not jump
   after the first visit.

   Auto mode (data-dsm-lazy-live) is switched on only for long transcripts
   while a send/turn is live. content-visibility:auto skips layout/style/
   paint for the many offscreen rows, so the per-commit cost no longer grows
   with the whole transcript. Only rows that were pre-sized by the controller
   ([data-dsm-lazy-size]) join auto mode: rows landing during the turn keep
   their real layout so the stage measures their actual height (a brand-new
   tail row would otherwise report the 140px placeholder), and staged rows are
   excluded because the stage measures their own clamped geometry. The
   explicit setting still turns it on for every row at all times. */
html[data-dsm-lazy-rows='on'] :is([data-slot="conversation.chat.flow"], [data-step-process-content]) > :is(
    [data-chat-flow-kind],
    [data-chat-group-key]
  ),
html[data-dsm-lazy-live='on'] :is([data-slot="conversation.chat.flow"], [data-step-process-content]) > :is(
    [data-chat-flow-kind],
    [data-chat-group-key]
  )[data-dsm-lazy-size]:not([data-dsm-staged]) {
  content-visibility: auto;
  contain-intrinsic-size: auto 140px;
}

/* Only rows that were truly inserted after the observer attached carry the
   marker; existing and re-rendered rows never replay the entrance. The marker
   lands on the row itself (its seat keeps animation: none), so the pop never
   touches the box the app measures. Keyframes live in the reduced-motion
   block below, so an OS-level "reduce motion" removes the entrance entirely. */
/* The live "deep diving / elapsed" status line is never shown. It is collapsed
   to zero height rather than hidden with the old sr-only clip
   (\`position:absolute\` + 1px): the row is a flex item of the flow column, and
   taking it out of flow dropped the slot the host reserves for it, so the tail
   gained the whole slot in one frame when a completed Turn's actions row took
   that slot over. Collapsing it in place keeps the host's structural selectors
   (\`.flowItem[turn-tail] + .running\`, the gap rules, the divider's
   \`:nth-last-child\` lookup) working, keeps the row in the accessibility tree
   for the live region inside it, and gives the space back.

   \`height\` alone is not enough: a flex item's automatic minimum size is
   content-based, so \`min-height: 0\` and \`overflow: hidden\` are what actually
   let it reach zero. The host's own 12px gap and the content's 4px offset are
   cancelled too — the row contributes exactly nothing, so the answer's last
   line sits where it did before this status existed. */
[data-chat-running] {
  height: 0 !important;
  min-height: 0 !important;
  max-height: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  overflow: hidden !important;
  opacity: 0 !important;
  pointer-events: none !important;
}

/* A hidden row must not keep the whale tail and the shimmer running on the
   compositor for the whole turn. */
[data-chat-running] :is(svg, span, div) {
  animation-play-state: paused !important;
}

/* First-token placeholder styled like a process-group header row. */
[data-dsm-first-token] {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 10px 0 6px;
  padding: 0;
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  color: var(--dsw-alias-label-tertiary);
  animation: dsm-first-token-pulse calc(1400ms * var(--dsm-scale, 1)) var(--dsm-ease-in-out) infinite;
}

[data-dsm-first-token]::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.6;
}

/* New rows are revealed by the flow scroll, not by element entrances. Killing
   the remaining keyframes prevents an outer repaint cascade when a running
   step inserts DOM inside a tag/group. */
:is([data-slot="conversation.chat.flow"], [data-step-process-content])
  > [data-chat-flow-kind] > [data-slot="conversation.chat.node"],
[data-chat-group-key] > div:first-child,
[data-chat-flow-kind="assistant-step"] :is(p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, table) {
  animation: none !important;
}

@media (prefers-reduced-motion: no-preference) {
  /* Shared overlay entrances for every surface the app portals. */
  @keyframes dsm-glass-sheen {
    0%, 100% { background-position: 0% 50%; }
    50%      { background-position: 100% 50%; }
  }
  @keyframes dsm-first-token-pulse {
    0%, 100% { opacity: 0.45; }
    50%      { opacity: 0.95; }
  }
  /* --- App base layer ------------------------------------------------ */
  /* Hover, focus and state colours cross-fade instead of snapping. Zero
     specificity keeps every component's own transition authoritative. */
  :where(button, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="option"], a, summary) {
    transition:
      background-color var(--dsm-t-1) var(--dsm-ease-soft),
      color var(--dsm-t-1) var(--dsm-ease-soft),
      border-color var(--dsm-t-1) var(--dsm-ease-soft),
      opacity var(--dsm-t-1) var(--dsm-ease-soft),
      scale var(--dsm-press-duration) var(--dsm-press-ease);
  }

  :where(button, [role="button"]):active {
    --dsm-press-duration: var(--dsm-t-1);
    --dsm-press-ease: var(--dsm-ease-soft);
    scale: 0.985;
  }

  :where(input, textarea, select) {
    transition:
      background-color var(--dsm-t-1) var(--dsm-ease-soft),
      border-color var(--dsm-t-1) var(--dsm-ease-soft),
      box-shadow var(--dsm-t-2) var(--dsm-ease-soft);
  }

  /* Menus, dialogs and tooltips are entered by the JS surface controller
     (installSurfaceMotion). CSS keyframes could not be cancelled, so a surface
     React re-rendered kept replaying or froze mid-entrance — the flash this
     refactor removes. */

  /* The glass rim is still at rest; it only catches the light while the
     composer owns focus. */
  [data-composer-card]::before {
    animation: none;
  }

  [data-composer-card]:focus-within::before {
    /* One sweep per focus instead of a forever loop: background-position is
       not composited, so an infinite sheen repaints the rim for the whole
       session. The opt-in always mode below keeps the loop. */
    animation: dsm-glass-sheen calc(9s * var(--dsm-scale, 1)) var(--dsm-ease-in-out) 1;
  }

  html[data-dsm-sheen='always'] [data-composer-card]::before {
    animation: dsm-glass-sheen calc(9s * var(--dsm-scale, 1)) var(--dsm-ease-in-out) infinite !important;
  }

  html[data-dsm-sheen='off'] [data-composer-card]:focus-within::before {
    animation: none !important;
  }

  [data-composer-card] {
    transition:
      background-color calc(320ms * var(--dsm-scale, 1)) var(--dsm-ease-soft),
      box-shadow calc(320ms * var(--dsm-scale, 1)) var(--dsm-ease-soft);
  }

  /* Focus ring lives on the rim layer so it fades independently of the card's
     own elevation shadow, which the app may rewrite on focus. */
  [data-composer-card]::before {
    transition: box-shadow calc(380ms * var(--dsm-scale, 1)) var(--dsm-ease-soft);
  }

  [data-composer-card]:focus-within::before {
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.18),
      0 0 0 1px rgba(255, 255, 255, 0.12);
  }

  /* --- Model switcher ------------------------------------------------ */
  /* Trigger: eased hover chrome, a softer press, and a chevron that rides the
     same curve instead of the app's 120ms snap. */
  [data-dsm-model-trigger] {
    transition:
      background-color var(--dsm-t-1) var(--dsm-ease-soft),
      color var(--dsm-t-1) var(--dsm-ease-soft),
      scale var(--dsm-press-duration) var(--dsm-press-ease);
  }

  /* The host owns the chip's idle/hover/selected fills; only motion is added. */

  [data-dsm-model-trigger]:active {
    --dsm-press-duration: var(--dsm-t-1);
    --dsm-press-ease: var(--dsm-ease-soft);
    scale: 0.98;
  }

  [data-dsm-model-trigger] > svg:last-child {
    transition: transform var(--dsm-t-spring-tap) var(--dsm-ease-spring-tap);
  }

  /* Rows: hover and keyboard highlight cross-fade instead of filling at once. */
  [data-dsm-model-menu] :is([role="menuitem"], [role="menuitemradio"]) {
    transition:
      background-color var(--dsm-t-1) var(--dsm-ease-soft),
      color var(--dsm-t-1) var(--dsm-ease-soft),
      transform var(--dsm-t-2) var(--dsm-ease-out);
  }

  [data-dsm-model-menu] :is([role="menuitem"], [role="menuitemradio"]) svg {
    transition: transform var(--dsm-t-2) var(--dsm-ease-out);
  }

  [data-dsm-model-menu] [role="menuitem"]:hover svg:last-child {
    transform: translateX(2px);
  }

  [data-dsm-model-menu] :has(> [role="searchbox"]) {
    transition:
      background-color var(--dsm-t-1) var(--dsm-ease-soft),
      box-shadow var(--dsm-t-2) var(--dsm-ease-soft);
  }

  /* The dropdown entrance and its row stagger are JS (markMenu → menuMotion),
     so a re-render cannot replay them and no fill outlives the menu. */

  /* Effort rows are host-native; no plugin transitions on the track/thumb. */
}

/* Master/reduced-motion guards for the settings page's inline transitions.
   These inline styles are authored by React, not by the media block above, so
   without an explicit override they kept animating switches, chevrons and the
   advanced panel even when motion was disabled. */
html[data-dsm-motion='off'] [data-dsm-settings],
html[data-dsm-motion='off'] [data-dsm-settings] *,
html[data-dsm-motion='off'] [data-dsm-settings]::before,
html[data-dsm-motion='off'] [data-dsm-settings]::after {
  transition: none !important;
  animation: none !important;
}
html[data-dsm-motion='off'] [data-phase] header[data-window-drag] {
  transition: none !important;
}
html[data-dsm-motion='off'] [data-composer-card]::before,
html[data-dsm-motion='off'] [data-dsm-first-token],
html[data-dsm-motion='off'] [data-dsm-first-token]::before {
  animation: none !important;
}
@media (prefers-reduced-motion: reduce) {
  [data-dsm-settings],
  [data-dsm-settings] *,
  [data-dsm-settings]::before,
  [data-dsm-settings]::after,
  [data-phase] header[data-window-drag],
  [data-slot="conversation.chat.flow"] [data-dsm-staged] {
    transition: none !important;
    animation: none !important;
  }
}
`

    /**
     * Safety net: paint the stylesheet as soon as the module evaluates. The
     * apply() effect below owns its lifetime, but a failure in any optional
     * controller (settings page, React lookup) must never cost the visuals.
     */
    if (typeof document !== 'undefined') {
      try {
        document.getElementById(STYLE_ID)?.remove()
        const early = document.createElement('style')
        early.id = STYLE_ID
        early.setAttribute('data-dsh-flow-motion', '')
        early.textContent = CSS
        ;(document.head ?? document.documentElement).append(early)
      } catch { /* the apply() effect retries the same injection */ }
    }

    /* ================================================================== *
     * § 1 · Shared primitives
     * Capability guards, motion switches and the one honest layout helper
     * (panel height) that several controllers share.
     * ================================================================== */

    /** One curve for the layout animations, matching the stylesheet. */
    const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
    const OPEN_MS = 340
    const CLOSE_MS = 260

    /* ------------------------------------------------------------------ *
     * Shared primitives (decoupling layer).
     *
     * Controllers depend only on these helpers for capability checks,
     * reduced-motion and height animation ownership, instead of each
     * re-implementing (and inconsistently cleaning up) the same logic.
     * ------------------------------------------------------------------ */

    /**
     * The one conversation scroller. Every controller resolves it here so they
     * can never end up writing to different elements.
     */
    function resolveConversationScroller() {
      if (typeof document === 'undefined') return null
      const marked = document.querySelector('[data-conversation-scroll]')
      if (marked !== null) return marked
      let node = document.querySelector('[data-chat-flow]')
      while (node !== null) {
        const style = getComputedStyle(node)
        if (/(auto|scroll|overlay)/.test(style.overflowY)
          && node.scrollHeight > node.clientHeight + 4) return node
        node = node.parentElement
      }
      return null
    }

    /**
     * Native scrollTop access, independent of the live-follow smoother.
     *
     * The smoother defines an own `scrollTop` property on the conversation
     * scroller while a turn is live so the host's instant tail jumps can be
     * eased. Everything this bundle writes itself (the send bridge pin, the
     * back-to-bottom glide, follow bookkeeping) must reach the real scroll
     * position, not the smoother's destination, so those paths go through
     * these helpers.
     */
    const nativeScroll = new WeakMap()
    /** Cancels an in-flight live-follow ease, if the smoother owns one. */
    let cancelFollowGlide = () => {}
    /**
     * True while the back-to-bottom glide is driving the viewport.
     *
     * A send-time claim (see `interceptHostScroll`) refuses the host's own
     * vertical writes, and that button's tween writes through the same
     * property. The two can only overlap if a reader hits the button inside the
     * 1.6s after sending, and the reader's explicit request wins.
     */
    let viewportGlideActive = false
    function scrollTopNow(element) {
      const desc = nativeScroll.get(element)
      return desc === undefined ? element.scrollTop : desc.get.call(element)
    }
    function setScrollTopNow(element, value) {
      const desc = nativeScroll.get(element)
      if (desc === undefined) element.scrollTop = value
      else desc.set.call(element, value)
    }

    /**
     * JS motion engine.
     *
     * Every JS-driven animation in this bundle goes through one of these: the
     * engine owns the WAAPI animation, settles it exactly once on finish OR
     * cancel, and cancels the whole set when its controller is disposed. That
     * is what CSS keyframes could not give us — a keyframe keeps running (or
     * keeps its fill) after React has already replaced the node, which is the
     * flash we kept chasing.
     *
     * The `enter` method is the entrance primitive: the start state travels in
     * the animation itself (never as inline style), so nothing is painted in
     * the start state and nothing lingers in the after state. With no fill the
     * element ends exactly at its own computed style.
     */
    function createMotionEngine() {
      const entries = new Set()
      let disposed = false

      function retire(entry) {
        if (!entries.delete(entry)) return
        if (typeof entry.cleanup === 'function') entry.cleanup()
        try { entry.animation.cancel() } catch { /* already settled */ }
      }

      function adopt(animation, cleanup) {
        const entry = { animation, cleanup }
        entries.add(entry)
        const settle = () => retire(entry)
        animation.onfinish = settle
        animation.oncancel = settle
        return entry
      }

      return {
        /** Play one animation; returns null when the engine or WAAPI cannot. */
        play(element, keyframes, options, cleanup) {
          if (disposed || element === null) return null
          const animation = safeAnimate(element, keyframes, options)
          if (animation === null) return null
          return adopt(animation, cleanup)
        },
        /**
         * Entrance: fade + travel + a hint of scale, ending on the element's
         * own style. The caller supplies only the offsets that differ per
         * surface; the animation carries its own start state, so nothing is
         * painted before it starts and nothing lingers after it ends.
         */
        enter(element, from, options, cleanup, behavior) {
          if (disposed || element === null) return null
          // Glass surfaces must not be faded through an ancestor opacity: any
          // opacity < 1 on the ancestor disables backdrop-filter for the whole
          // subtree, so the glass vanishes during the animation and flashes in
          // at the end. Those callers pass { fade: false } and animate travel
          // and scale only.
          const fade = behavior === undefined || behavior.fade !== false
          const start = { opacity: 0, translate: '0 0', scale: 1 }
          if (from !== undefined) Object.assign(start, from)
          const end = { opacity: 1, translate: '0 0', scale: 1 }
          if (!fade) { delete start.opacity; delete end.opacity }
          return this.play(element, [start, end], options, cleanup)
        },
        /** Cancel everything this engine started. Safe to call twice. */
        dispose() {
          if (disposed) return
          disposed = true
          for (const entry of [...entries]) retire(entry)
          entries.clear()
        },
      }
    }

    /**
     * Run at the end of the current task's microtask checkpoint.
     *
     * MutationObserver callbacks are all served by one compound microtask, so a
     * microtask queued from inside one of them runs after every observer of
     * that batch has been served — including observers created after this one.
     */
    const afterTask = typeof queueMicrotask === 'function'
      ? queueMicrotask
      : fn => { Promise.resolve().then(fn) }

    /**
     * The send gesture, announced to every controller.
     *
     * A send is the one moment where content is committed by the gesture itself
     * — the optimistic echo row — before any liveness marker exists on screen.
     * Controllers that decide "is this new content live?" cannot all observe the
     * gesture separately without disagreeing about it, so the claim is recorded
     * once, here, and read as a recent fact by whoever needs it.
     */
    const sendSignal = {
      at: Number.NEGATIVE_INFINITY,
      note() { sendSignal.at = performance.now() },
      /** @param {number} ms - how long the claim stays recent. */
      recent(ms) { return performance.now() - sendSignal.at < ms },
    }

    /**
     * IME guard for keyboard gestures that may look like Enter-to-send.
     *
     * A candidate-confirming Enter belongs to the input method, never to the
     * send timeline. Most engines mark that keydown with `isComposing` or the
     * legacy keyCode 229, but WebKit/Safari can deliver it just after
     * `compositionend` with both flags cleared. Keep the composition open for
     * the same short tail window the host keymap uses (10ms), so a native
     * candidate pick is never mistaken for a bare send and a real Enter after
     * that window still animates normally.
     */
    const IME_COMMIT_TAIL_MS = 10
    function createImeGuard() {
      let composing = false
      let composingUntil = 0
      const onStart = () => {
        composing = true
        composingUntil = 0
      }
      const onEnd = () => {
        composing = false
        composingUntil = performance.now() + IME_COMMIT_TAIL_MS
      }
      // A composer replaced or unmounted mid-composition may never deliver
      // compositionend. Leaving `composing` latched would swallow every later
      // send animation, so focus leaving the editable also closes the window.
      const onFocusOut = () => {
        if (composing) onEnd()
      }
      return {
        attach(doc) {
          doc.addEventListener('compositionstart', onStart, true)
          doc.addEventListener('compositionend', onEnd, true)
          doc.addEventListener('focusout', onFocusOut, true)
        },
        detach(doc) {
          doc.removeEventListener('compositionstart', onStart, true)
          doc.removeEventListener('compositionend', onEnd, true)
          doc.removeEventListener('focusout', onFocusOut, true)
        },
        /** @param {KeyboardEvent} event - a keydown observed in capture. */
        isIme(event) {
          return event.isComposing === true
            || event.keyCode === 229
            || event.which === 229
            || composing
            || performance.now() < composingUntil
        },
      }
    }

    /**
     * Transcript identity, shared by every controller that observes the
     * conversation.
     *
     * The host replaces the transcript wholesale when another session is
     * opened, and it does so inside one commit: `[data-conversation-content]`
     * either survives with a new `data-conversation-session`, or is replaced
     * with its session already set, and the rows arrive in the same task.
     *
     * Every controller keeps per-element state for the transcript it is looking
     * at (revealed heights, the row stage, the pinned composer) and that state
     * belongs to the previous transcript, so the switch has to be detected
     * exactly once and BEFORE the new rows are painted. Detection therefore can
     * never be polled or deferred: an interval discovers the switch only after
     * the incoming conversation has been fully painted, and whatever motion it
     * then starts reads as the page being pulled up and dropped again. `sync()`
     * is called from the top of every observer callback instead — whichever
     * runs first performs the reset and the rest see nothing to do.
     */
    const transcriptSignal = {
      epoch: 0,
      listeners: new Set(),
      /** Cached container; a detached one is replaced by the next query. */
      content: null,
      /** Session id the cache was resolved for. */
      session: null,
      /** Set once the host has published a session id at least once. */
      published: false,
      /** The switch performed in this task, waiting for its entrance. */
      pending: null,
      tokens: 0,
      /** Mounted transcript container, read without touching the cache. */
      current() {
        if (typeof document === 'undefined') return null
        const cached = transcriptSignal.content
        if (cached !== null && cached.isConnected) return cached
        // This build also renders an embedded conversation (a preview inside
        // another surface). The chat column owns the transcript, so it is
        // preferred; taking whichever came first in document order would move
        // the identity onto a preview that opens and closes under us.
        return document.querySelector('[data-conversation-content]:not([data-conversation-variant="embedded"])')
          ?? document.querySelector('[data-conversation-content]')
      },
      /**
       * What makes this transcript this transcript.
       *
       * The host publishes the session on the container, which is the honest
       * key: it changes once per switch and never while paging history. Builds
       * that do not publish it fall back to the first row's key, which is what
       * this used to rely on alone.
       *
       * Once this host has published an id, a container without one is the
       * new-conversation screen, not an older build: answering with a row key
       * there would make the first message of a new conversation look like a
       * switch and slide the whole transcript.
       * @param {?Element} element - transcript container.
       * @returns {?string} identity, or null before a transcript exists.
       */
      identityOf(element) {
        if (element === null) return null
        const session = element.getAttribute('data-conversation-session')
        // An empty attribute is the new-conversation screen as well: React omits
        // an undefined prop but keeps '', so both shapes have to mean "no
        // session yet".
        if (session !== null && session !== '') {
          transcriptSignal.published = true
          return session
        }
        if (transcriptSignal.published) return null
        const first = element.querySelector('[data-chat-flow-key], [data-chat-anchor-key], [data-chat-node-key]')
        if (first === null) return null
        return first.getAttribute('data-chat-flow-key')
          ?? first.getAttribute('data-chat-anchor-key')
          ?? first.getAttribute('data-chat-node-key')
      },
      /**
       * Detect a replacement and announce it to every controller.
       * @returns {boolean} true only for the call that performed the reset.
       */
      sync() {
        const element = transcriptSignal.current()
        const replaced = element !== transcriptSignal.content
        const next = transcriptSignal.identityOf(element)
        const previous = transcriptSignal.session
        transcriptSignal.content = element
        transcriptSignal.session = next
        // A replaced DOM node is not by itself a conversation switch. React
        // remounts the same transcript container during a normal send (and
        // while its hero screen settles); treating that as a switch skipped
        // the first row's stage and replayed a whole-transcript slide. Only a
        // real session identity change is a switch.
        if (next === previous) return false
        // Hero ↔ session is not a switch: starting a conversation commits its
        // first row through the send path, which owns that motion. Sliding the
        // whole transcript there would be noise on every first message.
        if (previous === null || next === null) return false
        transcriptSignal.epoch += 1
        transcriptSignal.tokens += 1
        const token = transcriptSignal.tokens
        const pending = { element, token }
        transcriptSignal.pending = pending
        // The switch is good for this task only. Anything that reads it after
        // the transcript has been painted gets nothing — a late entrance is
        // exactly the defect this exists to prevent.
        afterTask(() => {
          if (transcriptSignal.pending === pending) transcriptSignal.pending = null
        })
        for (const listener of transcriptSignal.listeners) {
          try { listener() } catch { /* one controller cannot break the rest */ }
        }
        return true
      },
      /**
       * Hand the switch of this task to the one controller that plays it.
       * @returns {?{ element: ?Element, token: number }} null once painted.
       */
      take() {
        const pending = transcriptSignal.pending
        transcriptSignal.pending = null
        return pending === undefined ? null : pending
      },
      subscribe(listener) {
        transcriptSignal.listeners.add(listener)
        return () => transcriptSignal.listeners.delete(listener)
      },
    }

    /**
     * Opt-in sampling for the send path.
     *
     * Off by default and inert when off (every entry point returns before
     * touching the clock). Turn it on in the console with
     * `__dsmPerf.enable()`, or persist it with
     * `localStorage.setItem('dsm-perf', '1')` and reload. A send opens a
     * window; when the window closes the collected table, the long frames and
     * the layout read counters are printed. `__dsmPerf.flush()` prints on
     * demand, `__dsmPerf.disable()` stops everything.
     *
     * Only counters and durations are collected — never draft text or row
     * content.
     */
    function createPerf() {
      let on = false
      try { on = localStorage.getItem('dsm-perf') === '1' } catch { /* private mode */ }

      const stats = new Map()
      const longFrames = []
      const layout = new Map()
      const traces = []
      let windowTag = ''
      let windowTimer = 0
      let monitor = 0
      let lastFrameAt = 0
      let frameLabels = new Set()
      let frameReads = 0

      const zero = () => ({ calls: 0, total: 0, max: 0 })
      /** Shared no-op: `mark()` is called on hot paths and must not allocate. */
      const offMark = () => {}

      function record(label, ms) {
        const entry = stats.get(label) ?? zero()
        entry.calls += 1
        entry.total += ms
        if (ms > entry.max) entry.max = ms
        stats.set(label, entry)
      }

      function monitorStep(now) {
        monitor = requestAnimationFrame(monitorStep)
        const delta = lastFrameAt === 0 ? 0 : now - lastFrameAt
        lastFrameAt = now
        if (delta > 20) {
          longFrames.push({ ms: Math.round(delta), labels: [...frameLabels].join('+'), reads: frameReads })
          if (longFrames.length > 40) longFrames.shift()
        }
        frameLabels = new Set()
        frameReads = 0
      }

      const onVisibility = () => {
        // A background tab pauses rAF. The first resumed callback would see
        // the whole hidden interval as one giant "long frame"; reset the
        // baseline at the visibility boundary instead of blaming it on layout.
        lastFrameAt = 0
        frameLabels = new Set()
        frameReads = 0
      }

      function startMonitor() {
        if (monitor !== 0 || typeof requestAnimationFrame !== 'function') return
        lastFrameAt = 0
        monitor = requestAnimationFrame(monitorStep)
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      }

      function stopMonitor() {
        if (monitor !== 0) cancelAnimationFrame(monitor)
        monitor = 0
        lastFrameAt = 0
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
      }

      function report(tag) {
        stopMonitor()
        if (typeof console === 'undefined' || stats.size === 0) {
          stats.clear()
          longFrames.length = 0
          layout.clear()
          traces.length = 0
          return
        }
        const rows = []
        for (const [label, entry] of stats) {
          rows.push({
            label,
            calls: entry.calls,
            total: `${entry.total.toFixed(1)}ms`,
            avg: `${(entry.total / entry.calls).toFixed(2)}ms`,
            max: `${entry.max.toFixed(1)}ms`,
          })
        }
        rows.sort((a, b) => Number.parseFloat(b.total) - Number.parseFloat(a.total))
        const reads = {}
        for (const [key, value] of layout) reads[key] = value
        const frames = longFrames.slice(-12).map(frame => `${frame.ms}ms [${frame.labels || '-'}] reads:${frame.reads}`)
        try {
          console.log(`%c[dsm-perf] ${tag}`, 'color:#00a3a3;font-weight:600')
          console.table(rows)
          if (Object.keys(reads).length > 0) console.log('[dsm-perf] layout reads', reads)
          if (frames.length > 0) console.log('[dsm-perf] long frames\n' + frames.join('\n'))
          else console.log('[dsm-perf] no frame over 20ms')
          if (traces.length > 0) {
            const shown = traces.length > 120 ? traces.slice(-120) : traces
            const base = shown[0].t
            const lines = shown.map((entry, index) => {
              const offset = String(entry.t - base).padStart(4, ' ')
              const order = String(index).padStart(2, '0')
              const detail = entry.detail === '' ? '' : ` ${entry.detail}`
              return `${order} +${offset}ms ${entry.label}${detail}`
            })
            console.log('[dsm-perf] trace\n' + lines.join('\n'))
          }
        } catch { /* console gone */ }
        stats.clear()
        longFrames.length = 0
        layout.clear()
        traces.length = 0
      }

      const api = {
        get on() { return on },
        enable() {
          if (on) return
          on = true
          if (typeof window !== 'undefined') window.__dsmPerf = api
          try {
            console.info('%c[dsm-perf]', 'color:#00a3a3;font-weight:600',
              'sampling on — one turn is captured from the send until the reply ends')
          } catch { /* console gone */ }
        },
        disable() {
          on = false
          if (windowTimer !== 0) clearTimeout(windowTimer)
          windowTimer = 0
          stopMonitor()
          stats.clear()
          longFrames.length = 0
          layout.clear()
          traces.length = 0
        },
        shutdown() {
          api.disable()
          if (typeof window !== 'undefined' && window.__dsmPerf === api) delete window.__dsmPerf
        },
        /** Chronological decision log (why an animation did or did not run). */
        trace(label, detail) {
          if (!on) return
          const entry = { t: Math.round(performance.now()), label, detail: detail === undefined ? '' : String(detail) }
          traces.push(entry)
          if (traces.length > 600) traces.shift()
        },
        traces() { return traces.slice() },

        /** Print what was collected so far. */
        flush(tag = windowTag || 'manual') { report(tag) },
        /** Open a turn-scoped window: it closes when the turn goes idle. */
        openTurn(capMs = 900000) {
          if (!on) return
          windowTag = 'turn'
          startMonitor()
          if (windowTimer !== 0) clearTimeout(windowTimer)
          windowTimer = window.setTimeout(() => { windowTimer = 0; report('turn') }, capMs)
          try { console.info('%c[dsm-perf]', 'color:#00a3a3;font-weight:600', 'one full turn is being sampled (until the reply ends)') } catch { /* console gone */ }
        },
        closeTurn() {
          if (!on || windowTimer === 0) return
          clearTimeout(windowTimer)
          windowTimer = 0
          report('turn')
        },
        /** Open (or restart) the reporting window. */
        window(tag, ms) {
          if (!on) return
          windowTag = tag
          startMonitor()
          if (windowTimer !== 0) clearTimeout(windowTimer)
          windowTimer = window.setTimeout(() => {
            windowTimer = 0
            report(tag)
          }, ms)
        },
        /** Attribute a label to the current frame (long-frame context). */
        frame(label) {
          if (!on) return
          frameLabels.add(label)
        },
        /** Count a forced layout read at a known hot site. */
        read(label) {
          if (!on) return
          frameReads += 1
          layout.set(label, (layout.get(label) ?? 0) + 1)
        },
        count(label, n = 1) {
          if (!on) return
          const entry = stats.get(label) ?? zero()
          entry.calls += n
          stats.set(label, entry)
        },
        /** Time one synchronous phase; returns the callback result. */
        time(label, fn) {
          if (!on) return fn()
          const started = performance.now()
          try { return fn() } finally { record(label, performance.now() - started) }
        },
        /** Start a manual timer; the returned function records it once. */
        mark(label) {
          if (!on) return offMark
          const started = performance.now()
          let done = false
          return () => {
            if (done) return
            done = true
            record(label, performance.now() - started)
          }
        },
      }

      if (on) startMonitor()
      if (typeof window !== 'undefined') window.__dsmPerf = api
      return api
    }

    const PERF = createPerf()

    /**
     * Field diagnostics for the send path.
     *
     * A row that comes out stuck looks identical whether the clamp never
     * landed, the entrance never started, the frame loop died, or the viewport
     * is just showing the top of a row that grew below the fold. None of that
     * can be read from outside the rendering callbacks, and there is no console
     * in the desktop app — so the last few seconds of the send path are kept in
     * a small ring buffer and mirrored into localStorage, where they survive a
     * reload and can be read from the profile directory.
     *
     * Opt-in only: localStorage['dsh-better-ui-motion.debug'] = '1', then
     * reload. With the flag absent every entry point is inert: no sampler
     * interval, no ring buffer, no synchronous localStorage write and no
     * window error listeners are installed on the normal send path.
     */
    const DIAG_KEY = 'dsh-better-ui-motion.diagnostic'
    const DIAG_DEBUG_KEY = 'dsh-better-ui-motion.debug'
    const DIAG = { entries: [], timer: 0, enabled: false }
    try { DIAG.enabled = localStorage.getItem(DIAG_DEBUG_KEY) === '1' } catch { /* private mode */ }
    function diagClearTimer() {
      if (DIAG.timer === 0) return
      try { window.clearTimeout(DIAG.timer) } catch { /* no window */ }
      DIAG.timer = 0
    }
    function diagFlush() {
      if (!DIAG.enabled) return
      try { localStorage.setItem(DIAG_KEY, JSON.stringify(DIAG.entries)) } catch { /* private mode */ }
    }
    function diagPush(kind, data) {
      if (!DIAG.enabled || typeof window === 'undefined') return
      try {
        DIAG.entries.push([Math.round(performance.now()), kind, data])
        if (DIAG.entries.length > 400) DIAG.entries.splice(0, DIAG.entries.length - 400)
        if (DIAG.timer !== 0) return
        DIAG.timer = window.setTimeout(() => {
          DIAG.timer = 0
          diagFlush()
          // Once a second is enough: the entries are already in the ring buffer,
          // and localStorage writes are synchronous.
        }, 1200)
      } catch { /* diagnostics must never break the layer */ }
    }

    /** Keep the last uncaught error: a dead frame loop leaves no other trace. */
    function installDiagnostics() {
      if (!DIAG.enabled || typeof window === 'undefined') return () => {}
      // A build marker with the page clock: a fresh load is the only way this
      // is small, which is how a reload proves itself from the outside.
      diagPush('boot', { pn: Math.round(performance.now()), ua: String(navigator.userAgent).slice(-40) })
      diagFlush()
      // The heartbeat separates "the plugin stopped working" from "the plugin
      // stopped writing". It is opt-in: a write every two seconds is not
      // something an idle app should pay for.
      let beat = 0
      try {
        beat = window.setInterval(() => {
          diagPush('beat', { pn: Math.round(performance.now()) })
        }, 2000)
      } catch { beat = 0 }
      const onError = event => diagPush('error', {
        m: String(event.message ?? ''),
        s: String((event.error && event.error.stack) || '').slice(0, 600),
      })
      const onReject = event => diagPush('reject', {
        m: String((event.reason && event.reason.message) || event.reason || '').slice(0, 300),
        s: String((event.reason && event.reason.stack) || '').slice(0, 600),
      })
      window.addEventListener('error', onError)
      window.addEventListener('unhandledrejection', onReject)
      return () => {
        if (beat !== 0) window.clearInterval(beat)
        window.removeEventListener('error', onError)
        window.removeEventListener('unhandledrejection', onReject)
        diagPush('dispose', { pn: Math.round(performance.now()) })
        diagFlush()
        // diagPush may have armed the throttle timer above: clear its handle
        // so an unload never leaves a dangling callback or storage write.
        diagClearTimer()
      }
    }

    // One line per materialization: the only reliable way to tell which build
    // the page is actually running when a stale tab keeps 404ing the newer
    // revision.
    try {
      console.info('%c[dsh-better-ui-motion]', 'color:#00a3a3;font-weight:600', 'v1.3.3 module evaluated')
      if (PERF.on) {
        console.info('%c[dsm-perf]', 'color:#00a3a3;font-weight:600',
          'sampling is ON — one turn is captured from the send until the reply ends')
      }
    } catch { /* console gone */ }

    /**
     * Reveal duration, in milliseconds.
     *
     * The visible pace used to hide inside a decay constant scaled by a magic
     * multiplier. It is calibrated here instead: for any pending amount the
     * per-frame rate is derived so the box settles in about this long, which
     * turns the pace into one number that can be set rather than guessed.
     */
    /**
     * Paragraph height reveal.
     *
     * Measured out of the app as it actually behaves: the host appends text in
     * chunks and drops its streaming marker between phases, so the reveal fell
     * through to the FINAL_RATE drain (≈ two frames, invisible) while still
     * writing a height on almost every frame — 937 write frames per turn and
     * the layout each one forces. It bought nothing the reader can see, so it is
     * off. Rows still play their height entrance; text simply arrives as the
     * host paints it.
     */
    const PARAGRAPH_REVEAL = false

    const REVEAL_MS = 660
    const REVEAL_SNAP = 0.4

    /** Per-frame exponential rate that lands within REVEAL_MS of the target. */
    function revealRate(distance, dt) {
      const span = Math.max(distance, REVEAL_SNAP)
      const tau = Math.min(420, Math.max(90, REVEAL_MS / Math.log(span / REVEAL_SNAP)))
      return Math.min(0.85, 1 - Math.exp(-Math.max(0, dt) / tau))
    }

    /**
     * Duration scale from the settings. The inline token is the fast path; a
     * stylesheet/class token (documented `.dsh-motion-off { --dsm-scale:0 }`)
     * is only consulted when the inline value is absent.
     */
    const motionScale = () => {
      if (typeof document === 'undefined') return 1
      const root = document.documentElement
      let raw = root.style.getPropertyValue('--dsm-scale')
      if (raw === '') {
        try { raw = getComputedStyle(root).getPropertyValue('--dsm-scale') } catch { raw = '' }
      }
      const value = Number.parseFloat(raw)
      return Number.isFinite(value) ? Math.max(0, value) : 1
    }

    /**
     * Keep a delayed animation from painting its own final state.
     *
     * A WAAPI animation with `delay` only applies its keyframes once it enters
     * the active phase, and `fill: 'none'` explicitly opts out of the before
     * phase. A staggered entrance with `fill: 'none'` therefore renders every
     * delayed element fully settled for the length of its delay, then jumps it
     * back to the first keyframe and plays — the same "it was already there,
     * then it moved" defect as starting an animation a frame late, just with
     * the delay as the frame. `backwards` fills exactly the gap and leaves
     * nothing behind afterwards, so the correction belongs here, once, instead
     * of at each of the call sites that pass a delay.
     * @param {KeyframeAnimationOptions|number} options - caller options.
     * @returns {KeyframeAnimationOptions|number} options safe to play.
     */
    function motionOptions(options) {
      if (options === null || typeof options !== 'object') return options
      const delay = typeof options.delay === 'number' ? options.delay : 0
      if (!(delay > 0)) return options
      if (options.fill === 'none' || options.fill === undefined) {
        return { ...options, fill: 'backwards' }
      }
      if (options.fill === 'forwards') return { ...options, fill: 'both' }
      return options
    }

    /** WAAPI refuses some animations on detached or display:none nodes. */
    function safeAnimate(element, keyframes, options) {
      if (!hasAnimate()) return null
      try { return element.animate(keyframes, motionOptions(options)) } catch { return null }
    }

    const hasAnimate = () => typeof Element !== 'undefined'
      && typeof Element.prototype.animate === 'function'
    const hasRaf = () => typeof requestAnimationFrame === 'function'
    const hasResizeObserver = () => typeof ResizeObserver === 'function'
    /**
     * One writer at a time owns the conversation viewport. A timed hold cannot
     * deadlock: the owner that forgot to release simply expires. The streaming
     * pin and the bridge hold both consult it so they never fight the row
     * reveal or the back-to-bottom glide for the same scrollTop.
     */
    const viewportHold = { until: 0 }
    const holdViewport = ms => { viewportHold.until = Math.max(viewportHold.until, performance.now() + ms) }
    const viewportHeld = () => performance.now() < viewportHold.until
    /**
     * The first-token placeholder animates its own height/margins while it
     * collapses under a newly arrived reasoning row. Its host scroll follow is
     * already cancelled by the shrink itself; feeding that same delta into the
     * live follower/reserve folds would move the reasoning row down by the
     * hint's height before easing it back — the visible "thinking row jumps
     * once" when a reasoning block starts. The hint controller stamps this
     * window so the follower leaves those own layout frames alone.
     */
    const hintLayoutMotion = { until: 0 }

    const reducedMotionQuery = () => (typeof matchMedia === 'function'
      ? matchMedia('(prefers-reduced-motion: reduce)')
      : null)
    const isReduced = query => query !== null && query.matches
    const motionOff = () => typeof document !== 'undefined'
      && document.documentElement.dataset.dsmMotion === 'off'
    const chatOff = () => typeof document !== 'undefined'
      && document.documentElement.dataset.dsmChat === 'off'
    const followOff = () => typeof document !== 'undefined'
      && document.documentElement.dataset.dsmFollow === 'off'
    const overlaysOff = () => typeof document !== 'undefined'
      && document.documentElement.dataset.dsmOverlays === 'off'
    const modelOff = () => typeof document !== 'undefined'
      && document.documentElement.dataset.dsmModel === 'off'

    // Host locale fallbacks. The composer, CTA and back-to-bottom labels are
    // localized by DSH; keying gestures on English/Chinese alone silently
    // removed the motion in ja/es/fr/pt/ru/de. These predicates are shared by
    // the gesture, hint, CTA and scroll controllers so they never disagree.
    const isStopLabel = label => /stop|停止|暂停|停止生成|生成を停止|detener|arrêter|parar|останов|stoppen/i.test(String(label || ''))
    const isSendLabel = label => {
      const text = String(label || '')
      if (isStopLabel(text)) return false
      if (/settings|设置|設定|反馈|feedback/i.test(text)) return false
      return /send|发送|送信|enviar|envoyer|отправ|senden|submit|提交|queue|steer|排队|引导|キュー|очередь|colar|fileira|file d'attente|einreihen/i.test(text)
    }
    const isBottomLabel = label => /底部|bottom|最下部|fundo|bas|unten|низу|вниз/i.test(String(label || ''))
    /**
     * The new-conversation hero has a session id in this host, so an empty
     * transcript with a fresh id is not proof that history is loading. Its
     * phase marker distinguishes a blank new chat (rows will be the first
     * message) from an existing conversation whose rows are still fetching.
     */
    const isHeroTranscript = element => {
      if (element === null || element === undefined || typeof element.getAttribute !== 'function') return false
      if (element.getAttribute('data-content-phase') === 'hero') return true
      try { return element.querySelector('[data-content-phase="hero"]') !== null } catch { return false }
    }

    /**
     * One owned height animation per element (todo panel, dock zone).
     * A second call on the same element cancels the first; cleanup runs
     * exactly once on finish OR cancel, so inline styles can never strand.
     * @returns the WAAPI animation, or null when WAAPI is unavailable.
     */
    const panelHeightAnims = new WeakMap()
    function cancelPanelHeight(element) {
      const animation = panelHeightAnims.get(element)
      if (animation === undefined) return
      panelHeightAnims.delete(element)
      try { animation.cancel() } catch { /* already settled */ }
      clearPanelHeightStyles(element)
    }
    function clearPanelHeightStyles(element) {
      element.style.removeProperty('height')
      element.style.removeProperty('overflow')
      element.style.removeProperty('contain')
      element.style.removeProperty('will-change')
    }
    function animatePanelHeight(element, from, to, duration = 330) {
      if (!hasAnimate()) return null
      cancelPanelHeight(element)
      element.style.overflow = 'hidden'
      element.style.height = `${from}px`
      element.style.contain = 'layout paint'
      element.style.willChange = 'height'
      const animation = safeAnimate(element,
        [{ height: `${from}px` }, { height: `${to}px` }],
        { duration, easing: EASE, fill: 'forwards' },
      )
      if (animation === null) {
        clearPanelHeightStyles(element)
        return null
      }
      panelHeightAnims.set(element, animation)
      let done = false
      const finish = () => {
        if (done) return
        done = true
        // A superseded animation settles asynchronously: cleaning up then
        // would strip the inline height of the animation that replaced it.
        const current = panelHeightAnims.get(element)
        if (current !== undefined && current !== animation) return
        panelHeightAnims.delete(element)
        clearPanelHeightStyles(element)
        try { animation.cancel() } catch { /* already settled */ }
      }
      animation.onfinish = finish
      animation.oncancel = finish
      return animation
    }

    /* ================================================================== *
     * § 2 · Settings layer
     * Pure store first (read → sanitize → apply), then the React page.
     * ================================================================== */

    // React may not be in the module table yet while this bundle is loaded
    // early (`immediately`), so resolve it lazily and never fail the factory.
    let React = null
    function reactModule() {
      if (React !== null) return React
      try { React = require('react') } catch { React = null }
      return React
    }

    /** Persisted presentation preferences for the settings page. */
    const SETTINGS_KEY = 'dsh-better-ui-motion.settings.v1'
    const SETTINGS_DEFAULTS = {
      motion: 'on', scale: 1, chat: 'on', follow: 'on', disclosures: 'on', overlays: 'on',
      model: 'on', glass: 'on', blur: 8, alpha: 40, saturate: 130, sheen: 'focus',
      lazyRows: 'off', sendScroll: 'smooth',
    }

    /**
     * Pure validation/clamping for persisted settings. Anything unknown,
     * mistyped or out of range falls back to the default for that field —
     * a corrupted localStorage entry must degrade to defaults, never to
     * NaN CSS custom properties.
     */
    function sanitizeSettings(input) {
      const source = (typeof input === 'object' && input !== null) ? input : {}
      const onOff = (key) => (source[key] === 'off' ? 'off' : 'on')
      const lazy = source.lazyRows === 'on' ? 'on' : 'off'
      const num = (key, min, max, step) => {
        // Reject non-numbers outright: Number(null) and Number('') are 0, which
        // would otherwise clamp to the minimum instead of falling back to the
        // documented default.
        const value = source[key]
        if (typeof value !== 'number' || !Number.isFinite(value)) return SETTINGS_DEFAULTS[key]
        const clamped = Math.min(max, Math.max(min, value))
        // Land on the exact step the sliders present, rounded to two decimals:
        // restored state, the readout and the DOM can never disagree by a
        // float tail or by a value no control on the page could produce.
        return Math.round(Math.round(clamped / step) * step * 100) / 100
      }
      return {
        motion: onOff('motion'),
        scale: num('scale', 0.25, 2, 0.05),
        chat: onOff('chat'),
        follow: onOff('follow'),
        disclosures: onOff('disclosures'),
        overlays: onOff('overlays'),
        model: onOff('model'),
        glass: onOff('glass'),
        blur: num('blur', 4, 24, 1),
        alpha: num('alpha', 20, 80, 2),
        saturate: num('saturate', 100, 200, 5),
        sheen: ['focus', 'always', 'off'].includes(source.sheen) ? source.sheen : SETTINGS_DEFAULTS.sheen,
        lazyRows: lazy,
        // How the viewport is handled when a message is sent from above the
        // tail: `smooth` glides to the floor on the same curve as the
        // back-to-bottom button, `keep` leaves the reader exactly where they
        // are, and `instant` is the host's own jump.
        sendScroll: ['smooth', 'keep', 'instant'].includes(source.sendScroll)
          ? source.sendScroll
          : SETTINGS_DEFAULTS.sendScroll,
      }
    }

    function readSettings() {
      try {
        const raw = localStorage.getItem(SETTINGS_KEY)
        if (raw === null) return sanitizeSettings(null)
        return sanitizeSettings(JSON.parse(raw))
      } catch {
        return sanitizeSettings(null)
      }
    }

    function writeSettings(value) {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(sanitizeSettings(value))) } catch { /* private mode */ }
    }

    function applySettings(value) {
      if (typeof document === 'undefined') return
      const clean = sanitizeSettings(value)
      const root = document.documentElement
      root.style.setProperty('--dsm-scale', String(clean.motion === 'off' ? 0 : clean.scale))
      root.style.setProperty('--dsm-blur', `${clean.blur}px`)
      root.style.setProperty('--dsm-glass-alpha', `${clean.alpha}%`)
      root.style.setProperty('--dsm-glass-alpha-dark', `${Math.max(8, Math.round(clean.alpha * 0.8))}%`)
      root.style.setProperty('--dsm-saturate', `${clean.saturate}%`)
      // Question bubbles keep the host's bubble hue; they sit a little denser than
      // the composer so glass never costs readability (alpha 20 → 50%, 40 → 70%,
      // 80 → 92% capped).
      root.style.setProperty('--dsm-bubble-fill', `${Math.min(92, clean.alpha + 30)}%`)
      root.dataset.dsmMotion = clean.motion
      root.dataset.dsmChat = clean.chat
      root.dataset.dsmFollow = clean.follow
      root.dataset.dsmDisclosures = clean.disclosures
      root.dataset.dsmOverlays = clean.overlays
      root.dataset.dsmModel = clean.model
      root.dataset.dsmGlass = clean.glass
      root.dataset.dsmSheen = clean.sheen
      root.dataset.dsmLazyRows = clean.lazyRows
      root.dataset.dsmSendScroll = clean.sendScroll
    }

    const SETTINGS_ATTRS = ['dsmMotion', 'dsmChat', 'dsmFollow', 'dsmDisclosures', 'dsmOverlays', 'dsmModel', 'dsmGlass', 'dsmSheen', 'dsmLazyRows', 'dsmSendScroll']
    const SETTINGS_VARS = ['--dsm-scale', '--dsm-blur', '--dsm-glass-alpha', '--dsm-glass-alpha-dark', '--dsm-saturate', '--dsm-bubble-fill']

    function installSettings() {
      if (typeof document === 'undefined') return () => {}
      applySettings(readSettings())
      // Every DSH window of this profile shares one localStorage. A change
      // saved elsewhere arrives here as a `storage` event; re-read it so the
      // root tokens never keep describing the choice that was replaced.
      const onStorage = event => {
        if (event === undefined || event === null || event.key === null || event.key === undefined || event.key === SETTINGS_KEY) {
          applySettings(readSettings())
        }
      }
      const canListen = typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        && typeof window.removeEventListener === 'function'
      if (canListen) window.addEventListener('storage', onStorage)
      return () => {
        if (canListen) window.removeEventListener('storage', onStorage)
        const root = document.documentElement
        for (const key of SETTINGS_ATTRS) delete root.dataset[key]
        for (const key of SETTINGS_VARS) root.style.removeProperty(key)
      }
    }

    const SETTINGS_NS = 'dshBetterUiMotion'
    const SETTINGS_TEXT = {
      zh: {
        description: '调节动画的快慢与开关，以及输入框与提问气泡的玻璃材质：模糊、透明度和饱和度。只影响本插件，改动即时生效并自动记住。',
        motion: '动效总开关',
        motionHint: '关闭后本层动画停止，只保留静态外观',
        scale: '动效强度',
        scaleHint: '缩放可控动效的时长（0.25×–2×）',
        advanced: '高级控制',
        advancedHint: '按区域、玻璃外观与实验功能分别调整',
        groupMotion: '动效分区',
        groupGlass: '玻璃外观',
        groupExperimental: '实验功能',
        chat: '对话区动效',
        chatHint: '新行生长、发送时间线与会话切换的柔和过渡',
        follow: '输出时平滑跟随',
        followHint: '模型输出时让新内容平滑滑入视野；关闭后恢复 DSH 原有的即时跟随',
        disclosures: '折叠高度动画',
        disclosuresHint: '过程分组、工具行、思考行、上下文注入与整轮折叠',
        overlays: '菜单、对话框与提示动画',
        overlaysHint: '浮层带方向地入场，退场留一层轻巧残影',
        model: '模型切换器动画',
        modelHint: '标签切换与下拉错峰入场',
        glass: '玻璃外观',
        glassHint: '输入框、提问气泡与页头共用；关闭后恢复不透明',
        lazyRows: '对话行懒渲染（实验）',
        lazyRowsHint: '滚出视口的行只保留占位尺寸，滚回来再渲染',
        sendScroll: '发送时视口',
        sendScrollHint: '停在对话流上方发送消息时，视口怎么处理；“平滑滑到底部”在动效关闭时按“直接到底部”执行，“保持当前位置”始终可用',
        sendScrollSmooth: '平滑滑到底部',
        sendScrollKeep: '保持当前位置',
        sendScrollInstant: '直接到底部',
        blur: '玻璃模糊',
        blurHint: '数值越低，下面的内容越清楚',
        alpha: '玻璃透明度',
        alphaHint: '数值越低，输入框与气泡越透',
        saturate: '玻璃饱和度',
        saturateHint: '数值越高，玻璃后面的颜色越鲜艳',
        sheen: '光边流动',
        sheenHint: '默认只在输入框获得焦点时流动一次',
        sheenFocus: '聚焦时',
        sheenAlways: '常亮',
        sheenOff: '关闭',
        restore: '恢复默认',
        allDefault: '全部为默认值',
        changed: '已改动 {n} 项，自动保存',
      },
      en: {
        description: 'Tune motion speed and switches, and the glass material of the composer and your question bubbles: blur, opacity and saturation. Only this plugin is affected; changes apply instantly and are remembered.',
        motion: 'Motion master switch',
        motionHint: 'Off stops this layer’s animation and keeps only the static look',
        scale: 'Motion scale',
        scaleHint: 'Scales controllable token durations; layout-clock timelines stay calibrated (0.25×–2×)',
        advanced: 'Advanced controls',
        advancedHint: 'Tune each motion surface, the glass look and experimental features separately',
        groupMotion: 'Motion surfaces',
        groupGlass: 'Glass appearance',
        groupExperimental: 'Experimental',
        chat: 'Conversation motion',
        chatHint: 'New rows grow in, the send timeline collapses the composer, and session switches settle softly',
        follow: 'Smooth follow while writing',
        followHint: 'Lets new content glide into view while the model writes; off restores the stock instant follow',
        disclosures: 'Disclosure heights',
        disclosuresHint: 'Process groups, tool rows, reasoning rows, context rows and the whole-turn fold',
        overlays: 'Menus, dialogs and tooltips',
        overlaysHint: 'Directional travel/scale on entrance and a light exit ghost instead of a hard snap',
        model: 'Model switcher motion',
        modelHint: 'Label swap and staggered dropdown entrance',
        glass: 'Glass appearance',
        glassHint: 'Shared by the composer, question bubbles and header; off restores opaque surfaces',
        lazyRows: 'Lazy conversation rows (experimental)',
        lazyRowsHint: 'Rows outside the viewport keep a placeholder size and render when scrolled back',
        sendScroll: 'Viewport on send',
        sendScrollHint: 'What happens when you send while reading above the tail; “Glide to the bottom” jumps when motion is off, while “Stay where I am” always stays available',
        sendScrollSmooth: 'Glide to the bottom',
        sendScrollKeep: 'Stay where I am',
        sendScrollInstant: 'Jump to the bottom',
        blur: 'Glass blur',
        blurHint: 'Lower values reveal more of what is underneath',
        alpha: 'Glass opacity',
        alphaHint: 'Lower values make the composer and bubbles more transparent',
        saturate: 'Glass saturation',
        saturateHint: 'Higher values make the colours behind the glass more vivid',
        sheen: 'Rim sweep',
        sheenHint: 'By default it only sweeps while the composer owns focus',
        sheenFocus: 'On focus',
        sheenAlways: 'Always',
        sheenOff: 'Off',
        restore: 'Restore defaults',
        allDefault: 'Everything is at its default',
        changed: '{n} changed · saved automatically',
      },
    }
    let settingsLocale = null

    /**
     * The settings page follows the DSH language, not the OS language: the
     * locale service re-renders this component when the user switches language.
     * When the service is absent the page falls back to Chinese.
     */
    function useSettingsText() {
      const locale = settingsLocale
      const [, setRevision] = React.useState(0)
      React.useEffect(() => {
        if (locale === null || typeof locale.subscribe !== 'function') return undefined
        return locale.subscribe(() => setRevision(value => value + 1))
      }, [locale])
      return locale !== null && typeof locale.bind === 'function'
        ? locale.bind(SETTINGS_NS)
        : key => SETTINGS_TEXT.zh[key] ?? key
    }

    /** One row of the settings page. */
    function SettingRow({ label, hint, control }) {
      return React.createElement('div', {
        style: {
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: '16px', padding: '10px 0', borderTop: '0.5px solid var(--dsw-alias-border-l1)',
        },
      }, React.createElement('span', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } },
        React.createElement('span', { style: { fontSize: '13px', color: 'var(--dsw-alias-label-primary)' } }, label),
        hint === undefined ? null : React.createElement('span', {
          style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary)' },
        }, hint),
      ), control)
    }

    /** A slider value as the readout shows it: no float tails, no unit math. */
    function formatSettingValue(value, unit) {
      const rounded = Number(Number(value).toFixed(2))
      return (Number.isFinite(rounded) ? String(rounded) : String(value)) + unit
    }

    /**
     * Apple-style on/off switch.
     *
     * A native 16px checkbox next to a 13px label reads as a form, and its hit
     * area is the glyph itself. This keeps the state model the store already
     * uses (the 'on'/'off' strings) and stays a real button with
     * role="switch", so Enter/Space, focus and assistive technology behave
     * exactly as before; only the paint changes. Disabled switches stay in the
     * tree, dimmed and inert, so a dependency (glass controls while glass is
     * off, motion surfaces while motion is off) reads as unavailable without
     * losing the choice already stored for it.
     */
    function Switch({ checked, onChange, label, disabled = false }) {
      return React.createElement('button', {
        type: 'button', role: 'switch', 'aria-checked': checked ? 'true' : 'false',
        'aria-label': label, disabled: Boolean(disabled),
        onClick: () => { if (!disabled) onChange(!checked) },
        style: {
          flex: '0 0 auto', position: 'relative', width: '38px', height: '22px',
          padding: 0, margin: 0, borderRadius: '11px', border: 'none',
          cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1,
          background: checked ? 'var(--dsw-alias-brand-primary)' : 'rgba(120, 120, 120, 0.34)',
          transition: 'background-color 200ms ease, opacity 160ms ease', WebkitTapHighlightColor: 'transparent',
        },
      }, React.createElement('span', {
        'aria-hidden': 'true',
        style: {
          position: 'absolute', top: '2px', left: '2px', width: '18px', height: '18px',
          borderRadius: '50%', background: '#fff',
          boxShadow: '0 1px 2px rgba(0, 0, 0, 0.24), 0 0 0 0.5px rgba(0, 0, 0, 0.06)',
          transform: 'translateX(' + (checked ? 16 : 0) + 'px)',
          transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        },
      }))
    }

    /** The disclosure chevron: one right-angle corner, rotated with the panel. */
    function Chevron({ open }) {
      return React.createElement('span', {
        'aria-hidden': 'true',
        style: {
          flex: '0 0 auto', width: '7px', height: '7px', marginRight: '5px',
          borderRight: '1.5px solid var(--dsw-alias-label-tertiary)',
          borderBottom: '1.5px solid var(--dsw-alias-label-tertiary)',
          transform: 'translateY(-2px) rotate(' + (open ? 225 : 45) + 'deg)',
          transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        },
      })
    }

    /** The settings.section contribution: coarse controls plus advanced detail. */
    function SettingsSection() {
      const t = useSettingsText()
      const [value, setValue] = React.useState(readSettings)
      const [advanced, setAdvanced] = React.useState(false)
      const latest = React.useRef(value)
      const skipWrite = React.useRef(false)
      const dirty = React.useRef(false)
      latest.current = value
      React.useEffect(() => {
        // Apply immediately (the variables are cheap), persist on a trailing
        // edge: dragging a slider fires a pointer event per pixel, and each
        // write was a sync JSON.stringify + localStorage.setItem.
        applySettings(value)
        if (skipWrite.current) {
          // State adopted from another window's storage event must not be
          // echoed back over a newer write from that window.
          skipWrite.current = false
          return undefined
        }
        dirty.current = true
        const timer = window.setTimeout(() => {
          writeSettings(value)
          dirty.current = false
        }, 150)
        return () => window.clearTimeout(timer)
      }, [value])
      React.useEffect(() => () => {
        // Unmount-only flush. Closing the settings page (or the window) inside
        // the debounce window used to drop the last change; a ref keeps the
        // latest value without re-registering this effect on every drag step.
        // Only locally dirty values are flushed; a value adopted from another
        // window must never overwrite that window on unmount.
        if (dirty.current) writeSettings(latest.current)
      }, [])
      React.useEffect(() => {
        // Another DSH window of this profile shares the same localStorage. Its
        // write arrives as a storage event; adopt it instead of showing (and
        // later overwriting it with) stale state. A null key means storage was
        // cleared, which reads back as the defaults.
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onStorage = event => {
          if (event !== undefined && event !== null && event.key !== null && event.key !== undefined && event.key !== SETTINGS_KEY) return
          dirty.current = false
          skipWrite.current = true
          setValue(readSettings())
        }
        window.addEventListener('storage', onStorage)
        return () => {
          if (typeof window.removeEventListener === 'function') window.removeEventListener('storage', onStorage)
        }
      }, [])
      const set = (key, next) => {
        dirty.current = true
        setValue(current => ({ ...current, [key]: next }))
      }
      const motionPaused = value.motion === 'off'
      const chatOff = value.chat === 'off'
      const glassOff = value.glass === 'off'
      const changed = Object.keys(SETTINGS_DEFAULTS).filter(key => value[key] !== SETTINGS_DEFAULTS[key]).length
      const toggle = (key, label, disabled = false) => React.createElement(Switch, {
        checked: value[key] === 'on',
        label,
        disabled,
        onChange: next => { if (!disabled) set(key, next ? 'on' : 'off') },
      })
      const slider = (key, min, max, step, unit, label, disabled = false) => {
        const readout = formatSettingValue(value[key], unit)
        return React.createElement('span', {
          style: { display: 'inline-flex', alignItems: 'center', gap: '8px', opacity: disabled ? 0.45 : 1 },
        },
          React.createElement('input', {
            type: 'range', min, max, step, value: value[key],
            'aria-label': label, 'aria-valuetext': readout, disabled: Boolean(disabled),
            style: { width: '140px', accentColor: 'var(--dsw-alias-brand-primary)', cursor: disabled ? 'default' : 'pointer' },
            onChange: event => { if (!disabled) set(key, Number(event.target.value)) },
          }),
          React.createElement('span', {
            style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', width: '48px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
          }, readout),
        )
      }
      const segment = (key, options, label, disabled = false) => React.createElement('span', {
        role: 'group', 'aria-label': label,
        style: { display: 'inline-flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'flex-end', opacity: disabled ? 0.45 : 1 },
      },
        options.map(([id, text]) =>
          React.createElement('button', {
            key: id, type: 'button', disabled: Boolean(disabled),
            'aria-pressed': value[key] === id ? 'true' : 'false',
            onClick: () => { if (!disabled) set(key, id) },
            style: {
              padding: '4px 10px', borderRadius: '999px', border: '0.5px solid var(--dsw-alias-border-l2)',
              background: value[key] === id ? 'var(--dsw-alias-interactive-bg-hover-solid)' : 'transparent',
              color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', cursor: disabled ? 'default' : 'pointer',
              transition: 'background-color 160ms ease',
            },
          }, text),
        ),
      )
      const advancedRow = (key, label, hint, disabled = false) => React.createElement(SettingRow, {
        key, label, hint, control: toggle(key, label, disabled),
      })
      const group = text => React.createElement('div', {
        key: 'group:' + text, role: 'presentation',
        style: { paddingTop: '12px', paddingBottom: '2px', fontSize: '11px', fontWeight: 600, letterSpacing: '0.04em', color: 'var(--dsw-alias-label-tertiary)' },
      }, text)
      return React.createElement('div', {
        'data-dsm-settings': '',
        style: { display: 'flex', flexDirection: 'column', gap: '4px', padding: '4px 0 24px', maxWidth: '640px' },
      },
      React.createElement('h2', {
        style: { margin: '0 0 6px', fontSize: '16px', fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      }, '动效&UI'),
      React.createElement('p', {
        style: { margin: '0 0 8px', fontSize: '12px', lineHeight: 1.6, color: 'var(--dsw-alias-label-secondary)' },
      }, t('description')),
      React.createElement(SettingRow, { key: 'motion', label: t('motion'), hint: t('motionHint'), control: toggle('motion', t('motion')) }),
      React.createElement(SettingRow, {
        key: 'scale', label: t('scale'), hint: t('scaleHint'),
        control: slider('scale', 0.25, 2, 0.05, '×', t('scale'), motionPaused),
      }),
      React.createElement(SettingRow, {
        key: 'sendScroll', label: t('sendScroll'), hint: t('sendScrollHint'),
        control: segment('sendScroll', [
          ['smooth', t('sendScrollSmooth')],
          ['keep', t('sendScrollKeep')],
          ['instant', t('sendScrollInstant')],
        ], t('sendScroll')),
      }),
      React.createElement('button', {
        type: 'button',
        'aria-expanded': advanced ? 'true' : 'false',
        onClick: () => setAdvanced(current => !current),
        style: {
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px',
          width: '100%', padding: '10px 0', margin: 0, border: 'none',
          borderTop: '0.5px solid var(--dsw-alias-border-l1)',
          background: 'transparent', cursor: 'pointer', textAlign: 'left', font: 'inherit',
          color: 'var(--dsw-alias-label-primary)',
        },
      },
        React.createElement('span', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } },
          React.createElement('span', { style: { fontSize: '13px' } }, t('advanced')),
          React.createElement('span', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary)' } }, t('advancedHint')),
        ),
        React.createElement(Chevron, { open: advanced }),
      ),
      // The panel is a 0fr→1fr grid row: the container's height animates from
      // its natural size instead of from a measured pixel value, so it opens
      // and closes on the same curve as the rest of this plugin without
      // reading layout, and the content is still in the DOM for the fade.
      React.createElement('div', {
        style: {
          display: 'grid',
          gridTemplateRows: advanced ? '1fr' : '0fr',
          transition: 'grid-template-rows 280ms cubic-bezier(0.22, 1, 0.36, 1)',
        },
      }, React.createElement('div', {
        // Collapsed content stays mounted (a height of zero, not a removal) so
        // the row heights never re-measure mid-animation; inert keeps its
        // controls out of the tab order while it is invisible.
        inert: advanced ? undefined : '',
        'aria-hidden': advanced ? 'false' : 'true',
        style: {
          minHeight: 0, overflow: 'hidden',
          opacity: advanced ? 1 : 0,
          transition: 'opacity 180ms linear',
        },
      },
        group(t('groupMotion')),
        advancedRow('chat', t('chat'), t('chatHint'), motionPaused),
        advancedRow('follow', t('follow'), t('followHint'), motionPaused || chatOff),
        advancedRow('disclosures', t('disclosures'), t('disclosuresHint'), motionPaused),
        advancedRow('overlays', t('overlays'), t('overlaysHint'), motionPaused),
        advancedRow('model', t('model'), t('modelHint'), motionPaused),
        group(t('groupGlass')),
        advancedRow('glass', t('glass'), t('glassHint')),
        React.createElement(SettingRow, {
          key: 'blur', label: t('blur'), hint: t('blurHint'),
          control: slider('blur', 4, 24, 1, 'px', t('blur'), glassOff),
        }),
        React.createElement(SettingRow, {
          key: 'alpha', label: t('alpha'), hint: t('alphaHint'),
          control: slider('alpha', 20, 80, 2, '%', t('alpha'), glassOff),
        }),
        React.createElement(SettingRow, {
          key: 'saturate', label: t('saturate'), hint: t('saturateHint'),
          control: slider('saturate', 100, 200, 5, '%', t('saturate'), glassOff),
        }),
        React.createElement(SettingRow, {
          key: 'sheen', label: t('sheen'), hint: t('sheenHint'),
          control: segment('sheen', [['focus', t('sheenFocus')], ['always', t('sheenAlways')], ['off', t('sheenOff')]], t('sheen'), glassOff || motionPaused),
        }),
        group(t('groupExperimental')),
        advancedRow('lazyRows', t('lazyRows'), t('lazyRowsHint')),
      )),
      React.createElement('div', {
        style: {
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
          paddingTop: '12px', borderTop: '0.5px solid var(--dsw-alias-border-l1)',
        },
      },
        React.createElement('span', {
          'aria-live': 'polite',
          style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary)' },
        }, changed === 0 ? t('allDefault') : t('changed').replace('{n}', String(changed))),
        React.createElement('button', {
          type: 'button',
          disabled: changed === 0,
          onClick: () => {
            if (changed !== 0) {
              dirty.current = true
              setValue({ ...SETTINGS_DEFAULTS })
            }
          },
          style: {
            padding: '5px 12px', borderRadius: '8px', border: '0.5px solid var(--dsw-alias-border-l2)',
            background: 'transparent', color: 'var(--dsw-alias-label-secondary)', fontSize: '12px',
            cursor: changed === 0 ? 'default' : 'pointer', opacity: changed === 0 ? 0.45 : 1,
            transition: 'opacity 160ms ease, background-color 160ms ease',
          },
        }, t('restore')),
      ),
      )
    }

    /** Register the settings page once React is resolvable; never throw. */
    function registerSettingsPage(ctx, stopped = () => false, setFrame = () => {}) {
      let attempts = 0
      let unregister = null
      let unregisterLocale = null
      // Dynamic access, not a hard inject: an older host without the locale
      // service still loads the plugin and keeps the Chinese fallback.
      let locale = null
      try { locale = typeof ctx.get === 'function' ? ctx.get('locale') : ctx.locale } catch { locale = null }
      if (locale !== undefined && locale !== null && typeof locale.bind === 'function') {
        settingsLocale = locale
        try {
          if (typeof locale.register === 'function') unregisterLocale = locale.register(SETTINGS_NS, SETTINGS_TEXT)
        } catch { unregisterLocale = null }
      }
      const tryRegister = () => {
        if (stopped()) return
        if (ctx.slots === undefined || ctx.slots === null || reactModule() === null) {
          if (attempts++ < 300) setFrame(requestAnimationFrame(tryRegister))
          return
        }
        try {
          const result = ctx.slots.inject('settings.section', () => ctx.slots.register({
            name: 'settings.section',
            id: 'dsh-better-ui-motion',
            order: 90,
            // The sidebar entry is the product name, not the package name: the
            // long `dsh-better-UI&Motion` label wrapped onto two lines in the
            // settings rail and read as a file name there.
            label: '动效&UI',
          }, SettingsSection))
          unregister = typeof result === 'function' ? result : null
        } catch {
          // No settings host: the motion layer stays active without the page.
        }
      }
      tryRegister()
      return () => {
        if (unregister !== null) unregister()
        if (typeof unregisterLocale === 'function') unregisterLocale()
        if (settingsLocale === locale) settingsLocale = null
      }
    }

    /* ================================================================== *
     * § 3 · Disclosure controller
     * Process groups, tool/reasoning cards, context rows, whole-Turn folds
     * and the native <details> retry row.
     * ================================================================== */

    /**
     * Animate disclosure heights so every open and close — not only the first
     * mount — pushes or pulls the content below it on the same curve.
     * @returns disposer removing listeners, frames and inline animation styles.
     */
    function installDisclosureMotion() {
      if (
        typeof document === 'undefined'
        || typeof requestAnimationFrame !== 'function'
        || typeof Element === 'undefined'
        || typeof Element.prototype.animate !== 'function'
      ) {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      const animations = new WeakMap()
      /** details row → its running height animation, so a second click supersedes it. */
      const detailsAnimations = new WeakMap()
      /** Rows with a live details animation, so dispose can retire them. */
      const detailsTouched = new Set()
      /** details row → the logical open state the animation is heading to. */
      const detailsTarget = new WeakMap()
      // Only elements with a LIVE animation are retained (removed on
      // finish/cancel). The former touched/rowsTouched strong Sets pinned
      // every animated row for the page lifetime — an unbounded leak on
      // long transcripts.
      const inflight = new Set()
      const pending = new Map()
      /** Exit overlays keep card/context content visible while the host unmounts it. */
      const pendingCardOverlays = new WeakMap()
      const liveCardOverlays = new Map()
      let frame = 0
      /** Short-lived viewport anchor for a transcript fold that began at the tail. */
      let floorPin = null

      const reduced = () => reduce !== null && reduce.matches

      /**
       * Remember whether a transcript disclosure was triggered while its reader
       * was already parked at the tail.
       *
       * The host hides the rows synchronously in the click task; the browser
       * clamps scrollTop for that collapsed document, then our rAF puts the
       * rows back with a WAAPI height animation. At the tail that leaves the
       * viewport one layout behind: the first frame paints the final clamped
       * position and the following frames pull it back, visibly bouncing.
       * Only this exact "reader at the tail" case is anchored below; a reader
       * scrolled into history keeps the host's own scroll anchoring.
       */
      function bottomViewport(target) {
        const scroller = resolveConversationScroller()
        if (scroller === null || !scroller.contains(target)) return null
        const floor = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
        return scroller.scrollTop >= floor - 2 ? { scroller } : null
      }

      function stopFloorPin(token) {
        const current = token === undefined ? floorPin : token
        if (current === null || floorPin !== current) return
        floorPin = null
        if (current.frame !== 0) {
          cancelAnimationFrame(current.frame)
          current.frame = 0
        }
        window.removeEventListener('wheel', current.release, true)
        window.removeEventListener('touchstart', current.release, true)
        window.removeEventListener('pointerdown', current.release, true)
        document.removeEventListener('keydown', current.release, true)
      }

      /**
       * Follow the shrinking/growing floor while the disclosure WAAPI owns the
       * layout, then hand the scroller back. Only one rAF, no polling after the
       * animation; wheel/touch/pointer immediately release the anchor so the
       * reader always wins. The first write is synchronous in the flush task,
       * before the browser can paint the clamped intermediate state.
       */
      function startFloorPin(viewport, duration) {
        stopFloorPin()
        if (viewport === null || !viewport.scroller.isConnected) return
        const scroller = viewport.scroller
        const token = { scroller, frame: 0, lastFloor: null, until: performance.now() + duration + 250 }
        // Keyboard scrolling and assistive scrolling must win too; pointerdown
        // covers scrollbar drag, wheel/touch cover the other direct inputs.
        token.release = event => {
          if (event !== undefined && event.type === 'keydown'
            && !['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' '].includes(event.key)) return
          // A second disclosure click hands the anchor over at flush; the
          // press itself must not drop it early, or a held pointer on another
          // toggle lets the floor clamp before that toggle's rAF runs.
          if (event !== undefined && event.type === 'pointerdown') {
            const target = event.target
            if (target instanceof Element
              && target.closest('button[data-turn-process], [data-step-process] button[aria-expanded], [data-disclosure-row][role="button"], [role="button"][aria-expanded]') !== null) return
          }
          stopFloorPin(token)
        }
        // Capture on window, not bubble on the scroller: an intermediate glass
        // scroller or the host may stop propagation before a bubbling wheel /
        // touch / pointer reaches us. Capture still lets the reader's gesture
        // run normally; it only releases this short-lived anchor.
        window.addEventListener('wheel', token.release, { passive: true, capture: true })
        window.addEventListener('touchstart', token.release, { passive: true, capture: true })
        window.addEventListener('pointerdown', token.release, { passive: true, capture: true })
        document.addEventListener('keydown', token.release, true)
        floorPin = token
        const pin = () => {
          if (floorPin !== token) return
          if (!scroller.isConnected) {
            stopFloorPin(token)
            return
          }
          const floor = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
          const top = scroller.scrollTop
          // If something other than our write moved away from the last floor
          // (an external scroller, a11y action or host takeover), yield at once
          // instead of tugging the viewport back.
          if (token.lastFloor !== null
            && Math.abs(top - token.lastFloor) > 3 && Math.abs(top - floor) > 3) {
            stopFloorPin(token)
            return
          }
          if (Math.abs(top - floor) > 0.25) {
            try { scroller.scrollTop = floor } catch { /* detached */ }
          }
          token.lastFloor = floor
        }
        token.pin = pin
        pin()
        const tick = () => {
          token.frame = 0
          if (floorPin !== token) return
          pin()
          // Primary lifetime is the real accepted WAAPI run; the deadline is
          // only a failsafe for a lost finish event or a detached target.
          if (inflight.size > 0 && performance.now() < token.until) token.frame = requestAnimationFrame(tick)
          else stopFloorPin(token)
        }
        token.frame = requestAnimationFrame(tick)
      }

      function cancel(element) {
        const animation = animations.get(element)
        if (animation === undefined) return false
        animations.delete(element)
        try { animation.cancel() } catch { /* already settled */ }
        return true
      }

      /** Padding/border an inline content-box height must add back. */
      function boxExtras(element) {
        const style = getComputedStyle(element)
        if (style.boxSizing === 'border-box') return 0
        return (Number.parseFloat(style.paddingTop) || 0)
          + (Number.parseFloat(style.paddingBottom) || 0)
          + (Number.parseFloat(style.borderTopWidth) || 0)
          + (Number.parseFloat(style.borderBottomWidth) || 0)
      }

      function clearInline(element) {
        element.style.removeProperty('height')
        element.style.removeProperty('overflow')
      }

      function clearRowInline(element) {
        element.style.removeProperty('height')
        element.style.removeProperty('overflow')
        element.style.removeProperty('margin-top')
        element.style.removeProperty('opacity')
      }

      /** Register a live animation; cleanup runs once, on finish or cancel. */
      function track(element, animation, cleanup, done) {
        if (animation === null) {
          // The engine refused the animation: undo the start styles and do not
          // register anything, so callers cannot leak a phantom animation.
          cleanup()
          return null
        }
        animations.set(element, animation)
        inflight.add(element)
        let settled = false
        const settle = (runDone) => {
          if (settled) return
          settled = true
          // `cancel()` drops the map entry before cancelling, and the cancel
          // event is dispatched asynchronously: by the time this runs a newer
          // animation may already own the node and have written its own inline
          // styles. Only clean up when nobody newer holds it — otherwise the
          // old animation would strip the new one's clip/height mid-flight.
          const current = animations.get(element)
          if (current !== undefined && current !== animation) return
          animations.delete(element)
          inflight.delete(element)
          cleanup()
          try { animation.cancel() } catch { /* already settled */ }
          if (runDone && typeof done === 'function') done()
        }
        animation.onfinish = () => settle(true)
        // Cancelled (superseded/disposed): styles must not strand, but the
        // completion callback must not run — a newer animation owns the node.
        animation.oncancel = () => settle(false)
        return animation
      }

      function animateHeight(element, from, to, duration, done, extrasOverride) {
        cancel(element)
        const extras = extrasOverride ?? boxExtras(element)
        const start = Math.max(0, from - extras)
        const end = Math.max(0, to - extras)
        element.style.overflow = 'hidden'
        element.style.height = `${start}px`
        return track(element, safeAnimate(element,
          [{ height: `${start}px` }, { height: `${end}px` }],
          { duration, easing: EASE, fill: 'forwards' },
        ), () => clearInline(element), done)
      }

      /** Ease one flow row's own height and gap so the rows below travel with it. */
      function animateRow(element, from, to, fromMargin, toMargin, duration, fromOpacity, toOpacity, done, extrasOverride) {
        cancel(element)
        const extras = extrasOverride ?? boxExtras(element)
        const start = Math.max(0, from - extras)
        const end = Math.max(0, to - extras)
        element.style.overflow = 'hidden'
        element.style.height = `${start}px`
        element.style.marginTop = `${fromMargin}px`
        element.style.opacity = `${fromOpacity}`
        return track(element, safeAnimate(element, [
          { height: `${start}px`, marginTop: `${fromMargin}px`, opacity: fromOpacity },
          { height: `${end}px`, marginTop: `${toMargin}px`, opacity: toOpacity },
        ], { duration, easing: EASE, fill: 'forwards' }), () => clearRowInline(element), done)
      }

      /** Ease a gap change on a row that stays visible around a fold. */
      function animateMargin(element, from, to, duration) {
        cancel(element)
        element.style.marginTop = `${from}px`
        return track(element, safeAnimate(element,
          [{ marginTop: `${from}px` }, { marginTop: `${to}px` }],
          { duration, easing: EASE, fill: 'forwards' },
        ), () => element.style.removeProperty('margin-top'))
      }

      /** Content height of an open group body, honouring its max-height cap. */
      function openHeight(body) {
        clearInline(body)
        const style = getComputedStyle(body)
        const parsed = Number.parseFloat(style.maxHeight)
        const cap = style.maxHeight === 'none' || !Number.isFinite(parsed)
          ? Number.POSITIVE_INFINITY
          : parsed
        return Math.min(body.scrollHeight, cap)
      }

      function applyGroup(item, scale) {
        const { body, group } = item
        if (!body.isConnected || !group.isConnected) return 0
        const header = group.querySelector('button[aria-expanded]')
        const openNow = header !== null && header.getAttribute('aria-expanded') === 'true'
        const wasRunning = animations.has(body)
        if (openNow === item.openBefore) return 0
        // Read the live height before cancelling: a running animation holds it.
        const hiddenNow = body.hasAttribute('hidden')
        const visible = hiddenNow ? (wasRunning ? item.before : 0) : body.getBoundingClientRect().height
        cancel(body)
        if (wasRunning) clearInline(body)
        if (openNow) {
          const from = wasRunning ? visible : 0
          if (body.hasAttribute('hidden')) body.removeAttribute('hidden')
          const scrollTop = scrollTopNow(body)
          const target = openHeight(body)
          if (target <= 0.5) return 0
          setScrollTopNow(body, scrollTop)
          const duration = OPEN_MS * scale
          if (animateHeight(body, from, target, duration, () => { setScrollTopNow(body, scrollTop) }) === null) return 0
          return duration
        }
        const from = wasRunning ? visible : (item.hidden ? 0 : item.before)
        if (from <= 0.5) {
          if (!body.hasAttribute('hidden')) body.setAttribute('hidden', 'until-found')
          return 0
        }
        body.removeAttribute('hidden')
        const duration = CLOSE_MS * scale
        if (animateHeight(body, from, 0, duration, () => {
          const now = group.querySelector('button[aria-expanded]')
          if (now === null || now.getAttribute('aria-expanded') !== 'true') {
            body.setAttribute('hidden', 'until-found')
          }
        }) === null) return 0
        return duration
      }

      /** Remove a prepared/live content overlay for this card root. */
      function clearCardOverlay(element) {
        const prepared = pendingCardOverlays.get(element)
        if (prepared !== undefined) {
          pendingCardOverlays.delete(element)
          prepared.overlay.remove()
        }
        const live = liveCardOverlays.get(element)
        if (live !== undefined) {
          liveCardOverlays.delete(element)
          try { live.animation.cancel() } catch { /* settled */ }
          live.overlay.remove()
        }
      }

      /**
       * Host DisclosureRow unmounts its body in the click commit. Clone the
       * open card before that happens, hide the cloned header (the real header
       * stays visible), and use the overlay to keep the content on screen while
       * the card collapses on its 260ms close curve. This avoids the emptied-
       * box shrink that read as the content vanishing first.
       */
      function prepareCardOverlay(root, toggle) {
        if (root === null || toggle === null || toggle.getAttribute('aria-expanded') !== 'true') return
        clearCardOverlay(root)
        try {
          if (root.querySelectorAll('*').length > 400 || root.querySelector('video, canvas, iframe') !== null) return
          const rect = root.getBoundingClientRect()
          if (rect.width < 8 || rect.height < 8) return
          const clone = root.cloneNode(true)
          clone.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'))
          let clonedHeader = clone.querySelector('[data-disclosure-header]')
            ?? clone.querySelector('[data-disclosure-row]')
          if (clonedHeader === null && toggle !== root) {
            // TurnTrigger uses a plain header button (no DisclosureRow marker):
            // follow the toggle's child-index path so the cloned header stays
            // in flow but hidden, and only the cloned body is visible.
            const path = []
            let node = toggle
            while (node !== null && node !== root && node.parentElement !== null) {
              path.push(Array.prototype.indexOf.call(node.parentElement.children, node))
              node = node.parentElement
            }
            if (node === root) {
              let cloned = clone
              for (let index = path.length - 1; index >= 0 && cloned !== null; index -= 1) {
                cloned = cloned.children[path[index]] ?? null
              }
              clonedHeader = cloned
            }
          }
          if (clonedHeader !== null) clonedHeader.style.visibility = 'hidden'
          clone.setAttribute('aria-hidden', 'true')
          clone.setAttribute('inert', '')
          const overlay = document.createElement('div')
          overlay.setAttribute('data-dsm-card-ghost', '')
          overlay.setAttribute('aria-hidden', 'true')
          Object.assign(overlay.style, {
            position: 'fixed',
            left: `${rect.left}px`,
            top: `${rect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: '1198',
            visibility: 'hidden',
            borderRadius: getComputedStyle(root).borderRadius,
          })
          Object.assign(clone.style, {
            position: 'absolute',
            left: '0',
            top: '0',
            width: `${rect.width}px`,
            margin: '0',
            background: 'transparent',
            boxShadow: 'none',
            borderColor: 'transparent',
          })
          overlay.append(clone)
          document.body.append(overlay)
          pendingCardOverlays.set(root, { overlay, height: rect.height })
        } catch { /* fixture or restricted DOM: animate the box without overlay */ }
      }

      function applyCard(item, scale) {
        const element = item.element
        if (!element.isConnected) return 0
        // Box extras are read before the first write so the animation does not
        // force a style recalc right after clearing the inline height.
        const extras = boxExtras(element)
        // Clear a running height first; otherwise its value is what we measure.
        cancel(element)
        clearInline(element)
        const after = element.getBoundingClientRect().height
        if (Math.abs(after - item.before) < 1.5) {
          clearCardOverlay(element)
          return 0
        }
        const closing = after < item.before
        const duration = (closing ? CLOSE_MS : OPEN_MS) * scale
        const prepared = closing ? pendingCardOverlays.get(element) : null
        if (closing && prepared !== undefined) pendingCardOverlays.delete(element)
        else clearCardOverlay(element)
        const animation = animateHeight(element, item.before, after, duration, undefined, extras)
        if (animation === null) {
          clearCardOverlay(element)
          if (prepared !== undefined) prepared.overlay.remove()
          return 0
        }
        if (closing && prepared !== undefined) {
          const overlay = prepared.overlay
          const ghost = safeAnimate(overlay, [
            { height: `${prepared.height.toFixed(2)}px`, opacity: 1 },
            { height: `${after.toFixed(2)}px`, opacity: 0.3 },
          ], { duration, easing: EASE, fill: 'forwards' })
          if (ghost === null) {
            overlay.remove()
          } else {
            overlay.style.visibility = ''
            liveCardOverlays.set(element, { overlay, animation: ghost })
            let ghostDone = false
            const endGhost = () => {
              if (ghostDone) return
              ghostDone = true
              if (liveCardOverlays.get(element)?.animation === ghost) liveCardOverlays.delete(element)
              try { ghost.cancel() } catch { /* settled */ }
              overlay.remove()
            }
            ghost.onfinish = endGhost
            ghost.oncancel = () => {
              if (ghostDone) return
              ghostDone = true
              if (liveCardOverlays.get(element)?.animation === ghost) liveCardOverlays.delete(element)
              overlay.remove()
            }
          }
        }
        return duration
      }

      /**
       * The whole-Turn control folds a run of sibling rows rather than one
       * body, so every row whose `hidden` state changed is eased on its own
       * height and gap; the rows below travel with the combined change.
       */
      function applyTurn(item, scale) {
        const folds = []
        const gaps = []
        // Read phase only: measure everything (including box extras) before
        // any write, so the write loop below never forces a style recalc
        // per row. Opening rows are the one exception — a running animation
        // must be cancelled before their natural size can be measured.
        for (const [element, before] of item.rows) {
          if (!element.isConnected) continue
          const hiddenNow = element.hasAttribute('hidden')
          const wasAnimating = animations.has(element)
          if (hiddenNow !== before.hidden || (wasAnimating && !hiddenNow)) {
            if (hiddenNow) {
              folds.push({ element, before, hiddenNow, extras: before.extras ?? boxExtras(element) })
              continue
            }
            if (wasAnimating && !before.hidden) {
              // close → open mid-flight. The host sees no hidden flip for a
              // row we already un-hid for the closing animation, so this used
              // to fall through to a neighbour-margin tween while the old
              // closing height stayed in charge. Capture the live animated
              // rect/margin/opacity, retire the old WAAPI + inline styles,
              // measure the natural open row, then retarget from that live
              // state. No snap back to zero/auto and no stranded inline clip.
              const liveHeight = element.getBoundingClientRect().height
              const liveStyle = getComputedStyle(element)
              const liveMargin = Number.parseFloat(liveStyle.marginTop) || 0
              const liveOpacity = Number.parseFloat(liveStyle.opacity)
              cancel(element)
              clearRowInline(element)
              const height = element.getBoundingClientRect().height
              if (height <= 0.5) continue
              const style = getComputedStyle(element)
              const margin = Number.parseFloat(style.marginTop) || 0
              const extras = style.boxSizing === 'border-box' ? 0
                : (Number.parseFloat(style.paddingTop) || 0)
                  + (Number.parseFloat(style.paddingBottom) || 0)
                  + (Number.parseFloat(style.borderTopWidth) || 0)
                  + (Number.parseFloat(style.borderBottomWidth) || 0)
              folds.push({
                element, before, hiddenNow, reversal: true, height, margin, extras,
                fromHeight: liveHeight, fromMargin: liveMargin,
                fromOpacity: Number.isFinite(liveOpacity) ? liveOpacity : 1,
              })
              continue
            }
            cancel(element)
            clearRowInline(element)
            const height = element.getBoundingClientRect().height
            if (height <= 0.5) continue
            const style = getComputedStyle(element)
            const margin = Number.parseFloat(style.marginTop) || 0
            const extras = style.boxSizing === 'border-box' ? 0
              : (Number.parseFloat(style.paddingTop) || 0)
                + (Number.parseFloat(style.paddingBottom) || 0)
                + (Number.parseFloat(style.borderTopWidth) || 0)
                + (Number.parseFloat(style.borderBottomWidth) || 0)
            folds.push({ element, before, hiddenNow, height, margin, extras })
            continue
          }
          if (hiddenNow) continue
          // Neighbouring visible rows also re-space around the folded block.
          const margin = Number.parseFloat(getComputedStyle(element).marginTop) || 0
          if (Math.abs(margin - before.margin) > 0.5) {
            gaps.push({ element, from: before.margin, to: margin })
          }
        }
        // Write phase.
        let duration = 0
        for (const gap of gaps) {
          if (animateMargin(gap.element, gap.from, gap.to, OPEN_MS * scale) !== null) {
            duration = Math.max(duration, OPEN_MS * scale)
          }
        }
        for (const change of folds) {
          const { element, before, hiddenNow } = change
          let animation = null
          let foldMs = hiddenNow ? CLOSE_MS * scale : OPEN_MS * scale
          if (hiddenNow) {
            cancel(element)
            clearRowInline(element)
            element.removeAttribute('hidden')
            animation = animateRow(element, before.height, 0, before.margin, 0, CLOSE_MS * scale, 1, 0.3, () => {
              // Re-check the host state before hiding: if the Turn was reopened
              // while this row was shrinking, hiding it here would disagree
              // with the app and leave the row invisible.
              const header = item.flow.querySelector('[data-chat-flow-kind="turn-process"] button[aria-expanded]')
              if (header !== null && header.getAttribute('aria-expanded') === 'true') return
              element.setAttribute('hidden', 'until-found')
            }, change.extras)
          } else if (change.reversal) {
            animation = animateRow(
              element,
              change.fromHeight, change.height,
              change.fromMargin, change.margin,
              OPEN_MS * scale, change.fromOpacity, 1,
              undefined, change.extras,
            )
          } else {
            animation = animateRow(element, 0, change.height, 0, change.margin, OPEN_MS * scale, 0.2, 1, undefined, change.extras)
          }
          if (animation !== null) duration = Math.max(duration, foldMs)
        }
        return duration
      }

      function flush() {
        frame = 0
        const items = [...pending.values()]
        pending.clear()
        if (reduced()) return
        // `--dsm-scale` is the documented kill switch for the whole layer.
        const root = document.documentElement
        const parsed = Number.parseFloat(getComputedStyle(root).getPropertyValue('--dsm-scale'))
        const scale = Number.isFinite(parsed) ? Math.max(0, parsed) : 1
        if (scale === 0) return
        let pinMs = 0
        let pinViewport = null
        for (const item of items) {
          const ms = item.kind === 'group' ? applyGroup(item, scale)
            : item.kind === 'turn' ? applyTurn(item, scale)
              : applyCard(item, scale)
          if (ms > pinMs) { pinMs = ms; pinViewport = item.viewport ?? null }
        }
        if (pinMs > 0) startFloorPin(pinViewport, pinMs)
      }

      function queue(element, item) {
        pending.set(element, item)
        if (frame === 0) frame = requestAnimationFrame(flush)
      }

      /**
       * Model-retry rows are a native `<details>`: no `hidden` attribute and no
       * `aria-expanded`, so the generic disclosure path never matched them and
       * the host toggled them instantly. Cancel the native activation, drive
       * `open` ourselves, and ease the measured height.
       */
      function animateDetails(details, scale) {
        // The logical target, not the DOM state: while a close animates the
        // element is still open, so reading details.open would make the next
        // click close it again instead of reopening.
        const wanted = detailsTarget.has(details) ? detailsTarget.get(details) : details.open
        const opening = !wanted
        const from = details.getBoundingClientRect().height
        // Measure the destination in the same read pass by flipping the state;
        // restoring it before any write keeps the animation start exact.
        details.open = opening
        const to = details.getBoundingClientRect().height
        details.open = opening || wanted
        detailsTarget.set(details, opening)
        // Supersede any animation still running on this row.
        const previous = detailsAnimations.get(details)
        if (previous !== undefined) {
          try { previous.animation.cancel() } catch { /* already settled */ }
          detailsAnimations.delete(details)
        }
        if (Math.abs(to - from) < 1) {
          // Nothing to animate, but the native toggle was already cancelled:
          // apply the requested state instead of swallowing the click.
          details.open = opening
          details.removeAttribute('data-dsm-animating')
          detailsAnimations.delete(details)
          return
        }
        details.setAttribute('data-dsm-animating', '')
        // Always animate current → destination: opening grows from the
        // collapsed height, closing shrinks from the open one.
        const animation = safeAnimate(details,
          [{ height: `${from}px` }, { height: `${to}px` }],
          { duration: (opening ? OPEN_MS : CLOSE_MS) * scale, easing: EASE, fill: 'forwards' },
        )
        if (animation === null) {
          details.open = opening
          details.removeAttribute('data-dsm-animating')
          return
        }
        const entry = { animation, opening }
        detailsAnimations.set(details, entry)
        detailsTouched.add(details)
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          if (detailsAnimations.get(details) !== entry) return
          detailsAnimations.delete(details)
          detailsTouched.delete(details)
          details.open = opening
          details.removeAttribute('data-dsm-animating')
          try { animation.cancel() } catch { /* already settled */ }
        }
        animation.onfinish = finish
        animation.oncancel = finish
      }

      function detailsToggle(target) {
        const summary = target.closest('summary')
        if (summary === null) return null
        const details = summary.parentElement
        if (details === null || details.tagName !== 'DETAILS') return null
        // Only the retry row is ours to animate; other native disclosures in
        // the transcript keep the host's behaviour.
        return details.closest('[data-chat-flow-kind="model-retry"]') !== null ? details : null
      }

      /** Highest laid-out descendant below `row` on the path to `anchor`. */
      function visualBox(row, anchor) {
        let node = anchor
        let best = null
        while (node !== null && node !== row && row.contains(node)) {
          let display = ''
          try { display = getComputedStyle(node).display } catch { display = '' }
          if (display !== 'contents') best = node
          node = node.parentElement
        }
        return best
      }

      function trigger(target, event) {
        if (!(target instanceof Element)) return
        if (document.documentElement.dataset.dsmDisclosures === 'off') return
        // Nothing below can animate on its own, so skip every measurement.
        if (reduced()) return
        const scaleNow = Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--dsm-scale'),
        )
        if (Number.isFinite(scaleNow) && scaleNow === 0) return

        const details = detailsToggle(target)
        if (details !== null) {
          // The app's own fold batch owns the row: leave it alone. The check
          // has to be the per-row marker (`collapse`/`reveal`, set by the
          // host's fold), not the scope attribute: the host also puts
          // `data-chat-motion` on the whole flow column for the duration of a
          // live turn, and matching that made this controller inert exactly
          // when the transcript is busiest.
          if (details.closest('[data-chat-motion="collapse"], [data-chat-motion="reveal"]') !== null) return
          if (reduced() || !hasAnimate()) return
          const scale = Number.parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue('--dsm-scale'),
          )
          if (!Number.isFinite(scale) || scale === 0) return
          // Cancel the native toggle, then animate our own.
          if (event !== undefined && typeof event.preventDefault === 'function') event.preventDefault()
          animateDetails(details, Math.max(0, scale))
          return
        }

        // A host-owned fold batch already animates these rows (per-row marker,
        // for the same reason as above).
        if (target.closest('[data-chat-motion="collapse"], [data-chat-motion="reveal"]') !== null) return

        // Whole-Turn headers fold a run of sibling rows.
        const turnRow = target.closest('[data-chat-flow-kind="turn-process"]')
        if (turnRow !== null) {
          const flow = turnRow.parentElement
          if (flow === null) return
          const rows = new Map()
          for (const child of flow.children) {
            if (!(child instanceof HTMLElement)) continue
            const style = getComputedStyle(child)
            rows.set(child, {
              hidden: child.hasAttribute('hidden'),
              height: child.getBoundingClientRect().height,
              margin: Number.parseFloat(style.marginTop) || 0,
              // Measured in this same read pass; animateRow must not read
              // computed style again inside its write loop.
              extras: style.boxSizing === 'border-box' ? 0
                : (Number.parseFloat(style.paddingTop) || 0)
                  + (Number.parseFloat(style.paddingBottom) || 0)
                  + (Number.parseFloat(style.borderTopWidth) || 0)
                  + (Number.parseFloat(style.borderBottomWidth) || 0),
            })
          }
          queue(flow, { kind: 'turn', flow, rows, viewport: bottomViewport(target) })
          return
        }

        // Turn trigger rows ("继续执行目标" / other wake-up receipts): the
        // host renders section[data-turn-trigger] > button[aria-expanded] +
        // conditionally mounted body. It is a flow row of kind "turn-trigger",
        // not one of the DisclosureRow kinds above. Animate the section on the
        // same 340/260ms curve and clone the open trigger before React removes
        // the body so closing keeps its content through the collapse.
        const turnTrigger = target.closest('[data-turn-trigger]')
        if (turnTrigger !== null) {
          const toggle = target.closest('button[aria-expanded]')
          if (toggle === null || toggle.parentElement !== turnTrigger) return
          prepareCardOverlay(turnTrigger, toggle)
          queue(turnTrigger, {
            kind: 'card', element: turnTrigger, before: turnTrigger.getBoundingClientRect().height,
            viewport: bottomViewport(target),
          })
          return
        }

        // Tool rows and assistant reasoning own one card-like container.
        const card = target.closest('[data-chat-call-id], [data-variant="think"]')
        if (card !== null) {
          const disclosure = target.closest('[data-disclosure-row]')
          if (disclosure !== null) prepareCardOverlay(card, disclosure)
          queue(card, {
            kind: 'card', element: card, before: card.getBoundingClientRect().height,
            viewport: bottomViewport(target),
          })
          return
        }

        // A context-injection row is a host DisclosureRow. Its slot wrapper is
        // `display: contents` (0×0, no box to animate), so target the actual
        // laid-out disclosure root below that wrapper instead.
        const contextRow = target.closest('[data-chat-flow-kind="context"]')
        if (contextRow !== null) {
          const disclosure = target.closest('[data-disclosure-row]')
          if (disclosure === null || !contextRow.contains(disclosure)) return
          const seat = visualBox(contextRow, disclosure)
          if (seat === null) return
          prepareCardOverlay(seat, disclosure)
          queue(seat, {
            kind: 'card', element: seat, before: seat.getBoundingClientRect().height,
            viewport: bottomViewport(target),
          })
          return
        }

        // Process-group headers open one measured body.
        const group = target.closest('[data-step-process]')
        if (group === null) return
        const body = group.querySelector('[data-step-process-body]')
        if (body === null) return
        const hidden = body.hasAttribute('hidden')
        const header = group.querySelector('button[aria-expanded]')
        queue(body, {
          kind: 'group', body, group, hidden,
          openBefore: header !== null && header.getAttribute('aria-expanded') === 'true',
          before: hidden ? 0 : body.getBoundingClientRect().height,
          viewport: bottomViewport(target),
        })
      }

      function onClick(event) {
        trigger(event.target, event)
      }

      // Host DisclosureRow headers are div[role=button][tabindex=0], not native
      // buttons: Enter/Space calls their React toggle directly and never emits
      // a click. Arm the same animation from a document-capture keydown before
      // that toggle so keyboard users get exactly the mouse motion.
      function onKeyDown(event) {
        if (event.defaultPrevented || event.repeat) return
        if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return
        const target = event.target
        if (!(target instanceof Element)) return
        if (target.closest('button, summary, a, input, textarea, select') !== null) return
        const row = target.closest('[data-disclosure-row][role="button"][aria-expanded], [role="button"][aria-expanded]')
        if (row === null || row.closest('[data-chat-flow-kind], [data-chat-call-id], [data-variant="think"]') === null) return
        trigger(row, event)
      }

      function dispose() {
        stopFloorPin()
        document.removeEventListener('click', onClick, true)
        document.removeEventListener('keydown', onKeyDown, true)
        for (const live of liveCardOverlays.values()) {
          try { live.animation.cancel() } catch { /* settled */ }
          live.overlay.remove()
        }
        liveCardOverlays.clear()
        document.querySelectorAll('[data-dsm-card-ghost]').forEach(node => node.remove())
        if (frame !== 0) {
          cancelAnimationFrame(frame)
          frame = 0
        }
        pending.clear()
        // Only live animations are in `inflight`; cancelling one fires its
        // oncancel, which settles styles. Iterate a copy: settle mutates it.
        // details rows animate outside the inflight set; retire them too.
        for (const element of detailsTouched) {
          const entry = detailsAnimations.get(element)
          if (entry !== undefined) {
            try { entry.animation.cancel() } catch { /* already settled */ }
            detailsAnimations.delete(element)
            element.open = entry.opening
            element.removeAttribute('data-dsm-animating')
          }
        }
        detailsTouched.clear()
        for (const element of [...inflight]) {
          const animation = animations.get(element)
          if (animation !== undefined) {
            try { animation.cancel() } catch { /* already settled */ }
          }
          clearInline(element)
          clearRowInline(element)
        }
        // WeakMap has no clear(); per-element deletes above (via oncancel
        // settle) are the whole cleanup. Remaining entries die with their nodes.
        inflight.clear()
      }

      document.addEventListener('click', onClick, true)
      document.addEventListener('keydown', onKeyDown, true)
      return dispose
    }

    /* ================================================================== *
     * § 4 · Model switcher
     * ================================================================== */

    /**
     * Mark the composer model trigger and the dropdown it portals, then ease the
     * label swap. The owning package exposes them only through an internal
     * style variable, so the plugin marks the two nodes it needs.
     * @returns disposer removing listeners, frames and observers.
     */
    function installModelLabelMotion() {
      if (typeof document === 'undefined' || typeof MutationObserver !== 'function') {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      const SLOT_TRIGGER = '[data-slot="conversation.input.model"] button[aria-haspopup="menu"]'
      const CARD_TRIGGER = '[data-composer-card] button[aria-haspopup="menu"]'
      let trigger = null
      let markedMenu = null
      let labelObserver = null
      let stateObserver = null
      let lastText = null
      let frame = 0
      let menuFrame = 0
      let attempts = 0
      let effortTrack = null
      let hostObserver = null
      let hostNode = null
      let menuObserver = null
      // Per-open bookkeeping: a drilled-in model pane adds new rows and its
      // checked icon inside the same menu element. Weak sets keep unrelated
      // re-renders of rows that already entered from replaying the entrance.
      let animatedRows = new WeakSet()
      let animatedChecks = new WeakSet()
      // Menu entrance + row stagger are JS-owned (see markMenu).
      const menuMotion = createMotionEngine()
      let enteredMenu = null

      function disconnectMenuObserver() {
        if (menuObserver !== null) menuObserver.disconnect()
        menuObserver = null
      }

      function watchMenuPanes(menu) {
        if (menu === null || menuObserver !== null || typeof MutationObserver !== 'function') return
        menuObserver = new MutationObserver(() => {
          if (trigger !== null && trigger.isConnected && trigger.getAttribute('aria-expanded') === 'true') scheduleMenuMark()
        })
        menuObserver.observe(menu, { childList: true, subtree: true })
      }

      function resetMenuEntrance() {
        enteredMenu = null
        animatedRows = new WeakSet()
        animatedChecks = new WeakSet()
        disconnectMenuObserver()
      }

      /**
       * Mark the dropdown so the stylesheet can own its surface, and play its
       * entrance once per open.
       *
       * `enter` is false on the rebinding paths. A surface found while
       * (re)binding the trigger may already be on screen — a hot reload, or a
       * menu that outlived a trigger remount — and replaying the 230ms lift on
       * a panel the reader is already looking at is exactly the "it was already
       * there, then it jumped" defect. The real entrance comes from the
       * `aria-expanded` observer, which runs before the menu is ever painted.
       * @param {boolean} enter - play the entrance when the menu is open.
       */
      function markMenu(enter = true) {
        if (trigger === null || !trigger.isConnected) return
        // A collapsed trigger means the next open is a new entrance.
        if (trigger.getAttribute('aria-expanded') !== 'true') resetMenuEntrance()
        const id = trigger.getAttribute('aria-controls')
        let menu = id === null ? null : document.getElementById(id)
        if (menu === null) {
          // Fallback for a surface that does not expose the reference yet.
          // The anchor style may sit on a wrapper that also contains the
          // trigger; marking that wrapper would scale the chip itself, so
          // a candidate containing the trigger is rejected.
          const candidates = document.querySelectorAll(
            'div[style*="--dsh-model-anchor"], section[style*="--dsh-model-anchor"], ul[style*="--dsh-model-anchor"]',
          )
          menu = null
          for (const candidate of candidates) {
            if (candidate.contains(trigger)) continue
            menu = candidate
            break
          }
        }
        if (menu === null) return
        if (markedMenu !== null && markedMenu !== menu) {
          markedMenu.removeAttribute('data-dsm-model-menu')
          disconnectMenuObserver()
        }
        menu.setAttribute('data-dsm-model-menu', '')
        markedMenu = menu
        // A collapsed trigger owns no entrance. The menu can still be mounted
        // for the frame or two it takes React to unmount it, and playing the
        // 230ms lift on a card that is on its way out re-showed it — a second
        // flash on top of the exit ghost.
        if (enter && trigger.getAttribute('aria-expanded') !== 'false') enterMenu(menu)
        if (trigger.getAttribute('aria-expanded') === 'true') watchMenuPanes(menu)
        setupEffort(menu)
      }

      /**
       * Enter the dropdown once per open: the panel lifts from its anchor and
       * the rows follow with a small stagger. Both are engine-owned WAAPI, so
       * re-rendering the menu while it is open cannot replay them, and closing
       * the menu leaves nothing behind (no fill, no delay list to stale).
       *
       * 0.3 and 0.4 both drill from the root cells into a model list inside the
       * same menu element (role menu → group, model options are menuitemradio
       * added later). The root cells enter with the card; a later pane gets its
       * own stagger and check spring without replaying the card or old rows.
       */
      function enterMenu(menu) {
        // Drop a reference to a menu React has already replaced.
        if (enteredMenu !== null && !enteredMenu.isConnected) enteredMenu = null
        const newOpen = menu !== enteredMenu
        if (newOpen) {
          animatedRows = new WeakSet()
          animatedChecks = new WeakSet()
        }
        enteredMenu = menu
        // The model switcher is its own feature zone: it follows the master
        // switch and its own switch, never the transcript zone's setting.
        if (motionOff() || document.documentElement.dataset.dsmModel === 'off' || isReduced(reduce)) return
        const scale = motionScale()
        if (!(scale > 0)) return
        if (newOpen) {
          menu.style.transformOrigin = 'bottom right'
          menuMotion.enter(menu, { translate: '0 10px', scale: 0.98 }, {
            duration: 230 * scale,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'none',
          }, () => { menu.style.removeProperty('transform-origin') }, { fade: false })
        }
        const rows = menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')
        let index = 0
        for (const row of rows) {
          if (animatedRows.has(row)) continue
          animatedRows.add(row)
          menuMotion.enter(row, { translate: '0 5px' }, {
            duration: 230 * scale,
            delay: Math.min(index, 6) * 18 * scale,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'none',
          })
          index += 1
        }
        const checked = menu.querySelector('[role="menuitemradio"][aria-checked="true"] > span:last-child svg')
        if (checked !== null && !animatedChecks.has(checked)) {
          animatedChecks.add(checked)
          // Scale rides the physical spring; opacity gets a short tween of
          // its own. Sharing the overshooting curve with opacity would clamp
          // at 1 and then blink down to 0.989 on the spring's undershoot.
          menuMotion.play(checked, [{ opacity: 0 }, { opacity: 1 }], {
            duration: 160 * scale,
            easing: EASE,
            fill: 'none',
          })
          menuMotion.play(checked, [
            { scale: 0.35 },
            { scale: 1 },
          ], { duration: SPRING_POP.millis * scale, easing: springTiming(SPRING_POP), fill: 'none' })
        }
      }

      /**
       * The effort pane keeps the host presentation; only the marker that the
       * overlay ghosts read ("a menu that stays open after a pick") is kept.
       * Positioning an invisible thumb and observing aria-checked would be
       * pure cost now that no custom slider is painted.
       */
      function setupEffort(menu) {
        const row = [...menu.querySelectorAll('[role="menuitemradio"]')]
          .find(candidate => candidate.querySelector('[data-model-id], [data-provider-id]') === null
            && candidate.parentElement !== null && candidate.parentElement.id === '')
        const track = row === undefined ? null : row.parentElement
        if (track === effortTrack) return
        if (effortTrack !== null && effortTrack.isConnected) {
          effortTrack.removeAttribute('data-dsm-effort-track')
          effortTrack.querySelector('[data-dsm-effort-thumb]')?.remove()
        }
        effortTrack = track
        if (track === null) return
        track.setAttribute('data-dsm-effort-track', '')
        // A thumb left behind by an older generation is not needed any more.
        track.querySelector('[data-dsm-effort-thumb]')?.remove()
      }

      function scheduleMenuMark() {
        if (menuFrame !== 0) return
        menuFrame = requestAnimationFrame(() => {
          menuFrame = 0
          markMenu()
        })
      }

      function animateSwap() {
        if (trigger === null || !trigger.isConnected || !hasAnimate()) return
        const text = trigger.textContent ?? ''
        if (text === lastText) return
        lastText = text
        if (motionOff() || document.documentElement.dataset.dsmModel === 'off') return
        if (reduce !== null && reduce.matches) return
        const scale = motionScale()
        if (!(scale > 0)) return
        const parts = [...trigger.querySelectorAll(':scope > span')]
        for (const [index, part] of parts.entries()) {
          menuMotion.play(part, [
            { opacity: 0.12, translate: '0 -5px', filter: 'blur(2.5px)' },
            { opacity: 1, translate: '0 0', filter: 'blur(0px)' },
          ], {
            duration: 260 * scale,
            delay: index * 25 * scale,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'none',
          })
        }
        menuMotion.play(trigger, [{ scale: 0.985 }, { scale: 1 }], {
          duration: SPRING_TAP.millis * scale,
          easing: springTiming(SPRING_TAP),
        })
      }

      function sync() {
        const next = document.querySelector(SLOT_TRIGGER) ?? document.querySelector(CARD_TRIGGER)
        if (next === trigger) {
          // Rebinding never plays: whatever is on screen was there first.
          if (next !== null) markMenu(false)
          return
        }
        if (labelObserver !== null) labelObserver.disconnect()
        if (stateObserver !== null) stateObserver.disconnect()
        labelObserver = null
        stateObserver = null
        if (trigger !== null) trigger.removeAttribute('data-dsm-model-trigger')
        trigger = next
        lastText = next === null ? null : next.textContent ?? ''
        if (next === null) return
        next.setAttribute('data-dsm-model-trigger', '')
        labelObserver = new MutationObserver(animateSwap)
        labelObserver.observe(next, { childList: true, subtree: true, characterData: true })
        stateObserver = new MutationObserver(() => {
          markMenu()
          scheduleMenuMark()
        })
        stateObserver.observe(next, { attributes: true, attributeFilter: ['aria-expanded'] })
        markMenu(false)
      }

      function retry() {
        frame = 0
        sync()
        if (trigger === null && attempts++ < 120) frame = requestAnimationFrame(retry)
      }

      // The composer is remounted when leaving the conversation for plugins and
      // when returning from it. A document click used to be the only rebind,
      // leaving hover/press/chevron CSS and host-initiated label changes dead
      // until the first click. Observe the current main outlet so the new
      // trigger is marked in the commit that mounts it, before paint.
      function watchHost() {
        const host = document.querySelector('[data-slot="main"]') ?? document.body
        if (host === null || host === hostNode) return
        if (hostObserver !== null) hostObserver.disconnect()
        hostNode = host
        hostObserver = new MutationObserver(() => {
          if (trigger !== null && trigger.isConnected) {
            if (!trigger.hasAttribute('data-dsm-model-trigger')) sync()
            return
          }
          const existing = document.querySelector(SLOT_TRIGGER) ?? document.querySelector(CARD_TRIGGER)
          if (existing !== trigger) {
            attempts = 0
            sync()
          }
        })
        hostObserver.observe(host, { childList: true, subtree: true })
      }

      const onClick = () => {
        // Full lookups only when the trigger is gone; the label and expansion
        // observers already cover everything else. This keeps a global query
        // off the click path.
        if (trigger === null || !trigger.isConnected) sync()
        else scheduleMenuMark()
      }

      document.addEventListener('click', onClick, true)
      frame = requestAnimationFrame(retry)
      watchHost()
      sync()
      return () => {
        document.removeEventListener('click', onClick, true)
        if (hostObserver !== null) hostObserver.disconnect()
        hostObserver = null
        hostNode = null
        disconnectMenuObserver()
        if (frame !== 0) cancelAnimationFrame(frame)
        if (menuFrame !== 0) cancelAnimationFrame(menuFrame)
        if (labelObserver !== null) labelObserver.disconnect()
        if (stateObserver !== null) stateObserver.disconnect()
        if (effortTrack !== null && effortTrack.isConnected) {
          effortTrack.removeAttribute('data-dsm-effort-track')
          effortTrack.querySelector('[data-dsm-effort-thumb]')?.remove()
        }
        menuMotion.dispose()
        enteredMenu = null
        if (markedMenu !== null) markedMenu.removeAttribute('data-dsm-model-menu')
        if (trigger !== null) trigger.removeAttribute('data-dsm-model-trigger')
        labelObserver = null
        stateObserver = null
        effortTrack = null
        markedMenu = null
        trigger = null
        animatedRows = new WeakSet()
        animatedChecks = new WeakSet()
      }
    }

    /* ================================================================== *
     * § 5 · Composer
     * Glass seat, conversation-header glass, approval morph.
     * ================================================================== */

    /**
     * The composer seat paints an opaque fade over the transcript, which would
     * leave the glass card blurring a flat colour. Find the painted ancestor and
     * soften it, without depending on its hashed class name.
     * @returns disposer removing the marker, listener and frame.
     */
    function installComposerSeat() {
      if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
        return () => {}
      }
      let marked = null
      let frame = 0
      let attempts = 0
      let gaveUp = false

      function mark() {
        frame = 0
        if (gaveUp) return
        // The host already marks the seat [data-composer-seat] and CSS covers
        // it directly; the JS walk is only a fallback for builds without that
        // attribute. Skipping the walk when the host mark exists keeps a
        // never-matching ancestor from costing 8 computed-style reads on
        // every click for the page lifetime.
        if (marked === null && document.querySelector('[data-composer-seat]') !== null) return
        const card = document.querySelector('[data-composer-card]')
        if (card === null) {
          if (attempts++ < 150) frame = requestAnimationFrame(mark)
          return
        }
        let node = card.parentElement
        for (let depth = 0; node !== null && depth < 8; depth += 1, node = node.parentElement) {
          const style = getComputedStyle(node)
          if (style.position === 'sticky' && style.bottom === '0px') {
            if (marked !== node) {
              if (marked !== null) marked.removeAttribute('data-dsm-composer-seat')
              node.setAttribute('data-dsm-composer-seat', '')
              marked = node
            }
            return
          }
        }
        // No painted seat in this build: stop paying for the walk on every
        // click. The host marker (when present) is covered by CSS anyway.
        gaveUp = true
      }

      const onClick = () => {
        if (marked === null || !marked.isConnected) mark()
      }

      document.addEventListener('click', onClick, true)
      attempts = 1
      frame = requestAnimationFrame(mark)
      return () => {
        document.removeEventListener('click', onClick, true)
        if (frame !== 0) cancelAnimationFrame(frame)
        if (marked !== null) marked.removeAttribute('data-dsm-composer-seat')
        marked = null
      }
    }

    /**
     * Composer ↔ approval morph.
     *
     * A pending approval takes over `conversation.composer`: the input card is
     * replaced by a `[data-approval-key]` card inside the same sticky seat. The
     * seat is bottom-anchored and sticky, so growing it lifts its top edge over
     * the transcript without moving a single row — and because the viewport is
     * never scrolled here, returning to the composer restores exactly the old
     * content height, so nothing is clamped in either direction.
     *
     * One height animation on the seat (the element both states share) plus a
     * short fade on the incoming content: no clones, no second timeline.
     * @returns disposer removing the observers, frames and inline styles.
     */
    function installApprovalMorph() {
      if (
        typeof document === 'undefined'
        || !hasRaf()
        || !hasResizeObserver()
        || !hasAnimate()
        || typeof MutationObserver !== 'function'
      ) {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      let seat = null
      let observer = null
      let sizeObserver = null
      let frame = 0
      let attempts = 0
      let animating = null
      let lastHeight = 0
      let hadApprovalKey = null
      let unsubSignal = null

      function resetSeat() {
        if (seat === null) return
        seat.style.removeProperty('height')
        seat.style.removeProperty('overflow')
        seat.style.removeProperty('justify-content')
      }

      function morph(incoming) {
        if (seat === null || !seat.isConnected) return
        if (reduce !== null && reduce.matches) return
        if (motionOff() || chatOff()) return
        // Capture where the seat is visibly sitting before releasing the old
        // WAAPI. Cancelling first and then reading lastHeight retargeted an
        // interrupted morph to the stale pre-animation baseline and snapped.
        const live = animating !== null ? seat.getBoundingClientRect().height : lastHeight
        if (animating !== null) {
          const previous = animating
          animating = null
          try { previous.cancel() } catch { /* already settled */ }
        }
        resetSeat()
        const to = seat.getBoundingClientRect().height
        const from = live
        // A height jump under ~2px needs no motion; just resync the baseline.
        if (!(from > 0) || Math.abs(to - from) < 2) {
          lastHeight = to
          return
        }
        lastHeight = to
        const fadeIn = () => {
          // Never put opacity on the glass composer card: opacity below 1
          // disables its backdrop-filter for the whole fade. The approval card
          // is not glass, so its incoming content keeps the fade.
          const glass = incoming.matches('[data-composer-card]') || incoming.closest('[data-composer-card]') !== null
          incoming.animate(
            glass ? [{ translate: '0 4px' }, { translate: '0 0' }] : [{ opacity: 0 }, { opacity: 1 }],
            { duration: 200, easing: EASE, fill: 'none' },
          )
        }
        // Growing the seat is safe: it is sticky and bottom-anchored, so it
        // lifts over the transcript instead of moving it. Shrinking it removes
        // scroll content and would clamp a reader parked at the floor, so the
        // close direction only eases the incoming content and lets layout settle.
        if (to < from) {
          fadeIn()
          return
        }
        // Bottom-align the incoming card while the seat is shorter than it, so
        // the growth reads as the box expanding upward over the transcript.
        seat.style.overflow = 'hidden'
        seat.style.justifyContent = 'flex-end'
        seat.style.height = `${from}px`
        fadeIn()
        const animation = safeAnimate(seat,
          [{ height: `${from}px` }, { height: `${to}px` }],
          { duration: 220, easing: EASE, fill: 'forwards' },
        )
        if (animation === null) {
          resetSeat()
          return
        }
        animating = animation
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          // A superseded animation settles asynchronously: clearing the seat
          // then would strip the height the newer morph is animating.
          if (animating !== animation) return
          animating = null
          resetSeat()
          try { animation.cancel() } catch { /* already settled */ }
        }
        animation.onfinish = finish
        animation.oncancel = finish
      }

      function bind() {
        frame = 0
        const scroller = document.querySelector('[data-conversation-scroll]')
        const next = scroller === null ? null : scroller.querySelector('[data-composer-seat]')
        if (next === null) {
          if (attempts++ < 150) frame = requestAnimationFrame(bind)
          return
        }
        if (next === seat) return
        attempts = 0
        if (observer !== null) observer.disconnect()
        if (sizeObserver !== null) sizeObserver.disconnect()
        seat = next
        lastHeight = next.getBoundingClientRect().height
        sizeObserver = new ResizeObserver(() => {
          if (animating !== null) return
          lastHeight = next.getBoundingClientRect().height
        })
        sizeObserver.observe(next)
        observer = new MutationObserver(() => {
          const approval = next.querySelector('[data-approval-key]')
          const key = approval === null ? null : (approval.getAttribute('data-approval-key') ?? '')
          // Only the approval boundary animates: a composer remount for any
          // other reason (session switch) must not morph. Comparing the key
          // instead of a boolean catches approval → approval replacements.
          if (key === hadApprovalKey) return
          hadApprovalKey = key
          const incoming = approval ?? next.querySelector('[data-composer-card]')
          if (incoming === null) return
          // Same microtask checkpoint, not the next task.
          //
          // A `setTimeout(0)` here runs after this frame has been painted, so
          // the seat was already on screen at its new height before the morph
          // captured it — and the ResizeObserver had already overwritten
          // `lastHeight` with that height, which made `from === to` and played
          // no morph at all. Reading inside the checkpoint is still before the
          // paint, and still before the observer delivery that steals the
          // baseline.
          afterTask(() => { morph(incoming) })
        })
        observer.observe(next, { childList: true, subtree: true })
        hadApprovalKey = next.querySelector('[data-approval-key]')?.getAttribute('data-approval-key') ?? null
      }

      // Swapping sessions replaces the seat; rebind on the next interaction.
      const onClick = () => {
        if (seat === null || !seat.isConnected) bind()
      }

      document.addEventListener('click', onClick, true)
      unsubSignal = transcriptSignal.subscribe(() => {
        // Session-switch remounts the seat. Rebind in the switch commit, not
        // on the reader's next click.
        if (seat === null || !seat.isConnected) {
          attempts = 1
          bind()
        }
      })
      attempts = 1
      frame = requestAnimationFrame(bind)
      return () => {
        document.removeEventListener('click', onClick, true)
        if (unsubSignal !== null) unsubSignal()
        unsubSignal = null
        if (frame !== 0) cancelAnimationFrame(frame)
        if (animating !== null) {
          try { animating.cancel() } catch { /* already settled */ }
          animating = null
        }
        if (observer !== null) observer.disconnect()
        if (sizeObserver !== null) sizeObserver.disconnect()
        resetSeat()
        seat = null
        observer = null
        sizeObserver = null
        hadApprovalKey = null
      }
    }

    /**
     * Publish the conversation header's height as --dsm-header-h so the scroll
     * body can reserve exactly that much top padding under the lifted glass.
     * The header grows when its tab strip wraps, so the value is measured, not
     * assumed.
     * @returns disposer removing the observer, listener, frame and property.
     */
    function installHeaderGlass() {
      if (typeof document === 'undefined' || !hasResizeObserver() || !hasRaf()) {
        return () => {}
      }
      // Scoped to the conversation column: this build also renders
      // header[data-window-drag] inside the settings and plugin pages.
      const HEADER = 'div[data-phase] header[data-window-drag]'
      let header = null
      let observer = null
      let frame = 0
      let attempts = 0
      let unsubSignal = null

      let published = -1
      function publish() {
        if (header === null || !header.isConnected) return
        const height = Math.round(header.getBoundingClientRect().height)
        if (height < 1 || height === published) return
        published = height
        document.documentElement.style.setProperty('--dsm-header-h', `${height}px`)
      }

      function bind() {
        frame = 0
        const next = document.querySelector(HEADER)
        if (next === header) return
        if (observer !== null) observer.disconnect()
        observer = null
        header = next
        if (next === null) {
          published = -1
          document.documentElement.style.removeProperty('--dsm-header-h')
          if (attempts++ < 150) frame = requestAnimationFrame(bind)
          return
        }
        attempts = 0
        publish()
        observer = new ResizeObserver(publish)
        observer.observe(next)
      }

      // Session switches remount the header; rebind before the next paint.
      const onClick = () => {
        if (header === null || !header.isConnected) bind()
        else publish()
      }

      document.addEventListener('click', onClick, true)
      unsubSignal = transcriptSignal.subscribe(() => {
        attempts = 1
        bind()
      })
      attempts = 1
      frame = requestAnimationFrame(bind)
      return () => {
        document.removeEventListener('click', onClick, true)
        if (unsubSignal !== null) unsubSignal()
        unsubSignal = null
        if (frame !== 0) cancelAnimationFrame(frame)
        if (observer !== null) observer.disconnect()
        published = -1
        document.documentElement.style.removeProperty('--dsm-header-h')
        header = null
        observer = null
      }
    }

    /* ================================================================== *
     * § 7a · Surface entrance controller
     * One observer, one engine: every surface the app portals (menu, listbox,
     * dialog, alertdialog, tooltip) gets a JS entrance exactly once, so a
     * re-render can never replay or freeze it. The model dropdown is excluded
     * here because it owns a staggered entrance in the model controller.
     * ================================================================== */

    /**
     * Enter newly mounted overlays.
     *
     * A CSS keyframe could not do this safely: it re-runs whenever the engine
     * or React recreates the node, and its fill keeps the after state attached
     * after the surface is reused. Here the animation is owned by an engine
     * that is disposed with the controller, the start state lives inside the
     * animation, and each element is entered once (WeakSet), so nothing can
     * flash a second time.
     *
     * @returns disposer removing the observer, the engine and any accept.
     */
    function installSurfaceMotion() {
      if (
        typeof document === 'undefined'
        || typeof MutationObserver !== 'function'
        || typeof getComputedStyle !== 'function'
      ) {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      const SELECTOR = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-menu-popup]'
      const engine = createMotionEngine()
      /** Surfaces already entered (or already on screen when we bound). */
      const entered = new WeakSet()
      let observer = null
      /**
       * A portaled surface can be re-created by React while it is opening; the
       * WeakSet cannot see the new node, so a rect/time window stops the same
       * card from playing its entrance twice.
       */
      let lastSurface = { rect: null, at: 0, key: '' }

      const off = () => motionOff() || overlaysOff() || isReduced(reduce)

      function options(duration, easing) {
        return { duration: duration * motionScale(), easing, fill: 'none' }
      }

      function recentlyPlayed(element) {
        if (lastSurface.rect === null || performance.now() - lastSurface.at > 500) return false
        const key = element.getAttribute('role') ?? (element.hasAttribute('data-menu-popup') ? 'menu-popup' : element.tagName)
        if (key !== lastSurface.key) return false
        try {
          const rect = element.getBoundingClientRect()
          const previous = lastSurface.rect
          return !(rect.right < previous.left || rect.left > previous.right
            || rect.bottom < previous.top || rect.top > previous.bottom)
        } catch { return false }
      }

      function enter(element) {
        if (entered.has(element) || element.hasAttribute('data-dsm-ghost')) return
        entered.add(element)
        if (off()) return
        // The dropdown owns its staggered entrance. Its marker may not be set
        // yet when the portal mounts, so the anchor variable is checked too.
        if (element.closest('[data-dsm-model-menu]') !== null) return
        if ((element.matches('[role="menu"]') || element.matches('[data-menu-popup]'))
          && element.closest('[style*="--dsh-model-anchor"]') !== null) return
        // Never stack on top of an animation another layer already owns. The
        // check is cheap here (only portaled surfaces, not transcript rows).
        try {
          if (typeof element.getAnimations === 'function' && element.getAnimations().length > 0) return
          if (getComputedStyle(element).animationName !== 'none') return
        } catch { /* style unavailable */ }
        if (recentlyPlayed(element)) return
        try {
          lastSurface = {
            rect: element.getBoundingClientRect(),
            at: performance.now(),
            key: element.getAttribute('role') ?? (element.hasAttribute('data-menu-popup') ? 'menu-popup' : element.tagName),
          }
        } catch { /* ignore */ }
        if (element.matches('[role="tooltip"]')) {
          engine.enter(element, { translate: '0 4px' },
            options(120, 'cubic-bezier(0.32, 0.72, 0, 1)'), undefined, { fade: false })
          return
        }
        if (element.matches('[role="dialog"], [role="alertdialog"]')) {
          engine.enter(element, { translate: '0 10px', scale: 0.96 },
            options(260, 'cubic-bezier(0.22, 1, 0.36, 1)'), undefined, { fade: false })
          return
        }
        // menu / listbox: anchored from its top edge.
        element.style.transformOrigin = '50% 0'
        engine.enter(element, { translate: '0 6px', scale: 0.97 },
          options(200, 'cubic-bezier(0.22, 1, 0.36, 1)'),
          () => { element.style.removeProperty('transform-origin') }, { fade: false })
      }

      /** Enter everything currently on screen without animating (first bind). */
      function prime() {
        for (const element of document.querySelectorAll(SELECTOR)) entered.add(element)
      }

      /**
       * Enter the surfaces this batch added, inside the callback that added
       * them.
       *
       * The observer callback is a microtask of the commit task, so it is the
       * last moment before the browser paints the new panel: starting here
       * means the entrance is already running when the panel is first shown.
       * Scheduling a frame — what this used to do — let the panel paint once at
       * its final geometry and only then pulled it back to the start keyframe,
       * which on a tall menu reads as the card jumping down a second time.
       */
      function scanAdded(node) {
        if (node.matches(SELECTOR)) enter(node)
        for (const element of node.querySelectorAll(SELECTOR)) enter(element)
      }

      prime()
      observer = new MutationObserver(records => {
        PERF.frame('surface:mutate')
        if (off()) return
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1) continue
            // A batch may add a wrapper around a surface, so the subtree is
            // walked; only what was added is visited, never the document.
            scanAdded(node)
          }
        }
      })
      observer.observe(document.body, { childList: true, subtree: true })

      return () => {
        observer?.disconnect()
        observer = null
        engine.dispose()
      }
    }

    /* ================================================================== *
     * § 7 · Overlays and app chrome
     * Exit ghosts, todo/dock panel heights, back-to-bottom.
     * ================================================================== */

    /**
     * Fade an overlay out after the app unmounts it: a pointer-inert clone keeps
     * the closing frame alive for one short exit animation.
     * @returns disposer removing listeners and leftovers.
     */
    function installExitGhosts() {
      if (
        typeof document === 'undefined'
        || typeof Element === 'undefined'
        || typeof Element.prototype.animate !== 'function'
      ) {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      // `[data-menu-popup]` is the primitives' menu surface when it carries a
      // search box: that variant renders no role at all, so a role-only list
      // left every searchable dropdown (the sidebar's More among them) with no
      // exit frame while the plain ones had one.
      const OVERLAY = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], '
        + '[data-menu-popup], [data-dsm-model-menu]'
      const ghosts = new Set()
      const panelMotion = createMotionEngine()

      function visibleOverlays() {
        // Skip our own ghosts: they keep role=menu/dialog for 170ms and a
        // second Escape/outside-press would clone the fading clone.
        return [...document.querySelectorAll(OVERLAY)].filter(element =>
          !element.hasAttribute('data-dsm-ghost')
          && !element.hasAttribute('inert')
          && !ghosts.has(element)
          && element.getClientRects().length > 0
          // Only the outermost surface of a nest: one exit frame per card.
          && (element.parentElement === null
            || element.parentElement.closest(OVERLAY) === null))
      }

      /** The settings panel lives in the left column; find its visible box. */
      function settingsPanel() {
        for (const element of document.querySelectorAll('[data-slot="sidebar.settings"]')) {
          const rect = element.getBoundingClientRect()
          if (rect.width > 180 && rect.height > 180) return element
        }
        return null
      }

      /** The active right-hand page behind the keyed main outlet. */
      function enterPanel(element) {
        if (element === null || motionOff() || overlaysOff() || (reduce !== null && reduce.matches)) return
        const scale = motionScale()
        if (!(scale > 0)) return
        panelMotion.play(element,
          [{ translate: '10px 0' }, { translate: '0 0' }],
          { duration: 220 * scale, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' },
        )
      }

      /** Lightweight visual snapshot used for the main panel. */
      function captureBox(element) {
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        return {
          rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          width: element.offsetWidth || rect.width,
          height: element.offsetHeight || rect.height,
          opacity: Number.parseFloat(style.opacity),
          translate: style.translate === 'none' ? '0 0' : style.translate,
          scale: style.scale === 'none' ? 1 : style.scale,
          transform: style.transform === 'none' ? 'none' : style.transform,
          transformOrigin: style.transformOrigin || '50% 50%',
        }
      }

      /**
       * Snapshot everything the exit clone must continue from: live opacity /
       * transform (a rapid close may happen during the entrance), scroll
       * positions and form values that cloneNode(true) does not carry.
       */
      function captureSurface(element) {
        const snap = captureBox(element)
        const all = [element, ...element.querySelectorAll('*')]
        snap.scrolls = all.map(node => ({ top: node.scrollTop, left: node.scrollLeft }))
        snap.fields = [...element.querySelectorAll('input, textarea, select')].map(node => ({
          value: node.value,
          checked: node.checked === true,
          selectedIndex: node.selectedIndex ?? -1,
        }))
        return snap
      }

      /**
       * Watch the keyed main outlet itself. A pointerdown-armed rAF fired
       * before a normal click's commit and missed every quick/normal or
       * keyboard navigation; the mutation callback runs in the commit task,
       * before paint, for pointer, keyboard and programmatic switches alike.
       */
      let mainOutlet = null
      let mainEl = null
      let mainSnapshot = null
      let mainObserver = null
      let mainFrame = 0
      let mainTries = 0

      function bindMain() {
        mainFrame = 0
        const outlet = document.querySelector('[data-slot="main"]')
        if (outlet === null) {
          if (mainTries++ < 150) mainFrame = requestAnimationFrame(bindMain)
          return
        }
        mainTries = 0
        if (outlet === mainOutlet && mainObserver !== null) return
        if (mainObserver !== null) mainObserver.disconnect()
        mainOutlet = outlet
        mainEl = outlet.firstElementChild
        mainSnapshot = mainEl === null ? null : captureBox(mainEl)
        mainObserver = new MutationObserver(() => {
          if (mainOutlet === null || !mainOutlet.isConnected) {
            bindMain()
            return
          }
          const after = mainOutlet.firstElementChild
          if (after === mainEl) return
          const before = mainEl
          const snap = mainSnapshot
          mainEl = after
          mainSnapshot = after === null ? null : captureBox(after)
          if (before !== null && !before.isConnected) ghost(before, snap ?? undefined)
          enterPanel(after)
        })
        mainObserver.observe(outlet, { childList: true })
      }

      function refreshMainSnapshot() {
        if (mainEl !== null && mainEl.isConnected) mainSnapshot = captureBox(mainEl)
      }

      function ghost(source, snapshot) {
        if (document.documentElement.dataset.dsmMotion === 'off') return
        if (reduce !== null && reduce.matches) return
        const isModel = source.matches('[data-dsm-model-menu]')
          || source.closest?.('[data-dsm-model-menu]') !== null
        // The model dropdown follows its own zone for both entrance and exit;
        // generic overlays (including tooltips) follow the overlays switch.
        if (isModel) { if (modelOff()) return }
        else if (overlaysOff()) return
        if (source.hasAttribute('data-dsm-ghost') || ghosts.has(source)) return
        const snap = snapshot ?? (source.isConnected ? captureSurface(source) : null)
        if (snap === null) return
        const rect = snap.rect
        if (rect.width < 8 || rect.height < 8) return
        // Large panels (whole conversation pages) are too costly to deep-clone;
        // skip the exit frame instead of stuttering. Applies also to the
        // disconnected-panel path, which previously bypassed the cap.
        if (source.querySelectorAll('*').length > 600) return
        // Cloning media duplicates decoders, and cloning glass surfaces would
        // both pay for the backdrop twice and flash when the clone fades out.
        if (source.querySelector('video, canvas, iframe') !== null) return
        if (source.querySelector('[data-composer-card], [data-message-bubble]') !== null) return
        const clone = source.cloneNode(true)
        clone.removeAttribute('id')
        clone.removeAttribute('data-dsm-model-menu')
        clone.removeAttribute('data-dsm-effort-track')
        clone.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'))
        clone.querySelectorAll('[data-dsm-effort-thumb]').forEach(node => node.remove())
        clone.querySelectorAll('[data-dsm-ghost]').forEach(node => node.remove())
        clone.setAttribute('aria-hidden', 'true')
        clone.setAttribute('inert', '')
        clone.setAttribute('data-dsm-ghost', '')
        const sx = snap.width > 0 ? rect.width / snap.width : 1
        const sy = snap.height > 0 ? rect.height / snap.height : 1
        // Place the fixed clone at the untransformed layout box, then start the
        // exit from the live computed opacity/translate/scale. The old code
        // placed it at the transformed bounding rect and reset the transform
        // to identity, visibly brightening and resizing a mid-entrance menu.
        const layoutLeft = rect.left - (snap.width - rect.width) / 2
        const layoutTop = rect.top - (snap.height - rect.height) / 2
        Object.assign(clone.style, {
          position: 'fixed',
          left: `${layoutLeft}px`,
          top: `${layoutTop}px`,
          width: `${snap.width}px`,
          height: `${snap.height}px`,
          margin: '0',
          zIndex: '1199',
          pointerEvents: 'none',
          animation: 'none',
          transformOrigin: snap.transformOrigin,
        })
        if (snap.fields !== undefined) {
          const fields = clone.querySelectorAll('input, textarea, select')
          for (let i = 0; i < fields.length && i < snap.fields.length; i += 1) {
            const field = fields[i]
            const saved = snap.fields[i]
            if (field.tagName === 'SELECT') field.selectedIndex = saved.selectedIndex
            else field.value = saved.value
            if (field.type === 'checkbox' || field.type === 'radio') field.checked = saved.checked
          }
        }
        document.body.append(clone)
        if (snap.scrolls !== undefined) {
          const nodes = [clone, ...clone.querySelectorAll('*')]
          for (let i = 0; i < nodes.length && i < snap.scrolls.length; i += 1) {
            nodes[i].scrollTop = snap.scrolls[i].top
            nodes[i].scrollLeft = snap.scrolls[i].left
          }
        }
        ghosts.add(clone)
        const start = {
          opacity: Number.isFinite(snap.opacity) ? snap.opacity : 1,
          translate: snap.translate,
          scale: snap.scale,
          transform: snap.transform,
        }
        const animation = safeAnimate(
          clone,
          [start, { opacity: 0, translate: '0 6px', scale: 0.98, transform: 'none' }],
          { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
        )
        if (animation === null) {
          clone.remove()
          ghosts.delete(clone)
          return
        }
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          clone.remove()
          ghosts.delete(clone)
        }
        // oncancel too: a cancelled ghost must not strand a frozen clone.
        animation.onfinish = finish
        animation.oncancel = finish
      }

      /**
       * Surfaces a gesture may be about to close, with the box they had.
       *
       * The press does not say *when* a surface leaves: an outside press closes
       * on `pointerdown`, a trigger toggle closes on `click`, and a selection can
       * close a frame later. Cloning on the press therefore painted a fading copy
       * on top of a card that was still fully opaque, and the real card then
       * vanished out from under it — the flash on "click the trigger again".
       * Remembering the box and cloning when the node is actually removed is both
       * later and exact, and it needs no guess about which of those paths ran.
       */
      const pending = new Map()
      const PENDING_MS = 700

      function rememberOverlay(element) {
        if (element.hasAttribute('data-dsm-ghost') || element.hasAttribute('inert')) return
        pending.set(element, { snapshot: captureSurface(element), at: performance.now() })
      }

      function prunePending() {
        const now = performance.now()
        for (const [element, entry] of pending) {
          if (now - entry.at > PENDING_MS || !element.isConnected) pending.delete(element)
        }
      }

      /** Remember every surface on screen while the gesture is still unresolved. */
      function rememberSurfaces() {
        for (const element of visibleOverlays()) rememberOverlay(element)
        if (pending.size > 0) {
          const now = performance.now()
          for (const [element, entry] of pending) {
            if (now - entry.at > PENDING_MS) pending.delete(element)
          }
        }
      }

      // Removal, not the press, is the signal. A dialog that ignores an outside
      // press, a menu that stays open after a pick, and a drilled pane that only
      // changed panes are all still connected here and cost nothing. Added
      // overlays are remembered here too, so a hover tooltip (no pointerdown)
      // and a searchable menu still get a faithful exit frame.
      const removal = new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1) continue
            if (typeof node.matches === 'function' && node.matches(OVERLAY)) {
              rememberOverlay(node)
              continue
            }
            // Do not deep-scan every transcript/composer subtree on every
            // streaming batch. Portaled overlays live outside the main view
            // (typically a body-level wrapper); scanning the conversation
            // commit here made the send frame tens of milliseconds heavier.
            const insideMain = typeof node.closest === 'function'
              && node.closest('[data-slot="main"], [data-composer-card]') !== null
            if (!insideMain && typeof node.querySelectorAll === 'function') {
              for (const element of node.querySelectorAll(OVERLAY)) rememberOverlay(element)
            }
          }
          for (const node of record.removedNodes) {
            if (node.nodeType !== 1) continue
            const candidates = typeof node.matches === 'function' && node.matches(OVERLAY)
              ? [node]
              : [...(node.querySelectorAll?.(OVERLAY) ?? [])]
            for (const element of candidates) {
              const entry = pending.get(element)
              if (entry === undefined) continue
              pending.delete(element)
              ghost(element, entry.snapshot)
            }
          }
        }
        if (pending.size > 0) prunePending()
      })

      function onPointerDown(event) {
        const target = event.target
        if (!(target instanceof Element)) return
        // Every surface on screen may be about to leave; the observer decides.
        rememberSurfaces()
        refreshMainSnapshot()
        const trigger = target.closest('button, [role="button"], a')
        if (trigger === null) return
        const label = `${trigger.getAttribute('aria-label') ?? ''} ${trigger.getAttribute('title') ?? ''} ${trigger.textContent ?? ''}`
        if (!/settings|设置|設定/i.test(label)) return
        const panel = settingsPanel()
        if (panel !== null) ghost(panel, captureSurface(panel))
      }

      function onKeyDown(event) {
        if (event.key !== 'Escape' && event.key !== 'Enter' && event.key !== ' ') return
        rememberSurfaces()
        refreshMainSnapshot()
      }

      function onClickCapture() {
        // The click capture runs after pointerdown but still before the host's
        // React handler, so this is the closest pre-removal state a clone can
        // capture (and covers programmatic/keyboard clicks with no pointerdown).
        rememberSurfaces()
        refreshMainSnapshot()
      }

      document.addEventListener('pointerdown', onPointerDown, true)
      document.addEventListener('click', onClickCapture, true)
      document.addEventListener('keydown', onKeyDown, true)
      bindMain()
      removal.observe(document.body, { childList: true, subtree: true })
      return () => {
        document.removeEventListener('pointerdown', onPointerDown, true)
        document.removeEventListener('click', onClickCapture, true)
        document.removeEventListener('keydown', onKeyDown, true)
        removal.disconnect()
        if (mainObserver !== null) mainObserver.disconnect()
        if (mainFrame !== 0) cancelAnimationFrame(mainFrame)
        mainObserver = null
        mainFrame = 0
        mainOutlet = null
        mainEl = null
        mainSnapshot = null
        pending.clear()
        panelMotion.dispose()
        for (const clone of ghosts) clone.remove()
        ghosts.clear()
      }
    }

    /**
     * The todo panel above the composer expands from its header. Ease the panel
     * height between the collapsed header and the open list so it unfolds and
     * folds instead of switching; the composer card keeps its bottom anchor.
     * @returns disposer removing the click listener.
     */
    function installTodoPanelMotion() {
      if (typeof document === 'undefined' || !hasRaf()) {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      let frame = 0
      let pending = null
      let activePanel = null

      function flush() {
        frame = 0
        if (pending === null) return
        const { panel, before } = pending
        pending = null
        if (!panel.isConnected) return
        if (motionOff() || chatOff()) return
        if (isReduced(reduce)) return
        // If an older height animation is still running, its fill owns the
        // current visual height: capture that live value, retire the old owner,
        // then measure the new natural target. Without an older animation the
        // current rect is already the post-commit target, so the click-time
        // `before` is the correct start of this first toggle.
        const running = panelHeightAnims.has(panel)
        const live = running ? panel.getBoundingClientRect().height : before
        cancelPanelHeight(panel)
        const after = panel.getBoundingClientRect().height
        if (Math.abs(after - live) < 1 || after < 1) return
        activePanel = panel
        animatePanelHeight(panel, live, after, 330)
      }

      function onClick(event) {
        const target = event.target
        if (!(target instanceof Element)) return
        const toggle = target.closest('[data-testid="todo-panel"] button[aria-expanded]')
        if (toggle === null) return
        const panel = toggle.closest('[data-testid="todo-panel"]')
        if (panel === null) return
        pending = { panel, before: panel.getBoundingClientRect().height }
        if (frame === 0) frame = requestAnimationFrame(flush)
      }

      document.addEventListener('click', onClick, true)
      return () => {
        document.removeEventListener('click', onClick, true)
        if (frame !== 0) cancelAnimationFrame(frame)
        pending = null
        if (activePanel !== null) cancelPanelHeight(activePanel)
        activePanel = null
      }
    }

    /**
     * The zone above the composer card (task list, docks) mounts or hides on a
     * click. Ease its height so it unfolds upward and folds away instead of
     * switching; the card below keeps the same bottom anchor.
     * @returns disposer removing the click listener.
     */
    function installDockExpandMotion() {
      if (typeof document === 'undefined' || !hasRaf()) {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      let frame = 0
      let pending = null
      let activeZone = null

      function zone() {
        const slot = document.querySelector('[data-slot="conversation.input.dock"]')
          ?? document.querySelector('[data-slot="conversation.composer.bar"]')?.previousElementSibling
          ?? null
        if (slot === null) return null
        if (getComputedStyle(slot).display !== 'contents') return slot
        // Slot wrappers are display: contents (0×0). Animate a real laid-out
        // descendant when the dock has one; if it is empty the caller sees no
        // height change and correctly does nothing.
        for (const child of slot.children) {
          const display = getComputedStyle(child).display
          if (display !== 'contents' && child.getBoundingClientRect().height > 0.5) return child
          for (const inner of child.querySelectorAll('*')) {
            const rect = inner.getBoundingClientRect()
            if (rect.height > 0.5 && getComputedStyle(inner).display !== 'contents') return inner
          }
        }
        return slot
      }

      function flush() {
        frame = 0
        if (pending === null) return
        const { element, before } = pending
        pending = null
        if (!element.isConnected) return
        if (motionOff() || chatOff()) return
        if (isReduced(reduce)) return
        const running = panelHeightAnims.has(element)
        const live = running ? element.getBoundingClientRect().height : before
        cancelPanelHeight(element)
        const after = element.getBoundingClientRect().height
        if (Math.abs(after - live) < 1 || after < 1) return
        activeZone = element
        animatePanelHeight(element, live, after, 330)
      }

      function onClick(event) {
        const target = event.target
        if (!(target instanceof Element)) return
        if (target.closest('[data-testid="todo-panel"]') !== null) return
        if (target.closest('[data-composer-card]') === null) return
        const element = zone()
        if (element === null) return
        const before = element.getBoundingClientRect().height
        if (before < 1 && element.childElementCount === 0) return
        pending = { element, before: element.getBoundingClientRect().height }
        if (frame === 0) frame = requestAnimationFrame(flush)
      }

      document.addEventListener('click', onClick, true)
      return () => {
        document.removeEventListener('click', onClick, true)
        if (frame !== 0) cancelAnimationFrame(frame)
        pending = null
        if (activeZone !== null) cancelPanelHeight(activeZone)
        activeZone = null
      }
    }

    /**
     * The back-to-bottom button jumps instantly. Intercept one click, ease the
     * scroller to its floor, then hand the original action back so the app's
     * follow state settles at the bottom.
     * @returns disposer removing listeners.
     */
    function installScrollToBottomMotion() {
      if (typeof document === 'undefined' || typeof requestAnimationFrame !== 'function') {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      const synthetic = new WeakSet()
      let cancel = null
      let resend = 0

      function scrollerOf() {
        const outermost = document.querySelector('[data-conversation-scroll]')
        if (outermost !== null && outermost.scrollHeight > outermost.clientHeight + 4) return outermost
        const flow = document.querySelector('[data-chat-flow]')
        let node = flow
        while (node !== null) {
          const style = getComputedStyle(node)
          if (/(auto|overlay|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) return node
          node = node.parentElement
        }
        return outermost
      }

      function animateScroll(element, from) {
        cancelFollowGlide()
        viewportGlideActive = true
        const start = performance.now()
        const duration = 420
        const step = now => {
          const t = Math.min(1, (now - start) / duration)
          const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
          // Streaming can grow the floor while we glide; always aim at the
          // floor that exists on this frame, never the one captured at click.
          const floor = Math.max(0, element.scrollHeight - element.clientHeight)
          setScrollTopNow(element, from + (floor - from) * eased)
          if (t < 1) cancel = requestAnimationFrame(step)
          else {
            cancel = null
            viewportGlideActive = false
          }
        }
        cancel = requestAnimationFrame(step)
      }

      function stop() {
        if (cancel !== null) {
          cancelAnimationFrame(cancel)
          cancel = null
        }
        viewportGlideActive = false
        // A gesture interrupted the glide: cancel the deferred synthetic click
        // too, otherwise the app snaps to the floor and undoes the scroll.
        if (resend !== 0) {
          clearTimeout(resend)
          resend = 0
        }
      }

      function onScrollKey(event) {
        if (cancel === null) return
        if (!['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' '].includes(event.key)) return
        const target = event.target
        if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]') !== null) return
        stop()
      }

      function onGesture() {
        if (cancel !== null) stop()
      }

      function onClick(event) {
        const target = event.target
        if (!(target instanceof Element)) return
        const button = target.closest('button[aria-label]')
        if (button === null) return
        const label = button.getAttribute('aria-label') ?? ''
        if (!isBottomLabel(label)) return
        if (button.closest('[data-conversation-scroll], [data-slot="conversation.chat.flow"]') === null) return
        if (synthetic.has(button)) {
          synthetic.delete(button)
          return
        }
        if (document.documentElement.dataset.dsmMotion === 'off') return
        if (document.documentElement.dataset.dsmChat === 'off') return
        if (reduce !== null && reduce.matches) return
        const scroller = scrollerOf()
        if (scroller === null) return
        const targetTop = scroller.scrollHeight - scroller.clientHeight
        if (targetTop - scrollTopNow(scroller) < 2) return
        event.preventDefault()
        event.stopPropagation()
        stop()
        holdViewport(460)
        animateScroll(scroller, scrollTopNow(scroller))
        resend = window.setTimeout(() => {
          resend = 0
          // The button may have unmounted during the glide; a click on a
          // detached node is a no-op in the app, so skip it deliberately
          // instead of synthesising against a dead tree.
          if (!button.isConnected) return
          synthetic.add(button)
          button.click()
        }, 440)
      }

      document.addEventListener('click', onClick, true)
      document.addEventListener('wheel', stop, { capture: true, passive: true })
      document.addEventListener('touchstart', stop, { capture: true, passive: true })
      document.addEventListener('pointerdown', onGesture, true)
      document.addEventListener('keydown', onScrollKey, true)
      return () => {
        document.removeEventListener('click', onClick, true)
        document.removeEventListener('wheel', stop, true)
        document.removeEventListener('touchstart', stop, true)
        document.removeEventListener('pointerdown', onGesture, true)
        document.removeEventListener('keydown', onScrollKey, true)
        stop()
        if (resend !== 0) clearTimeout(resend)
      }
    }

    /* NOTE: the former installComposerMotion (a second ResizeObserver +
       send-ghost + CTA-pop implementation) was deleted: it was never
       registered, and wiring it up would double-animate the composer.
       installSendTransitions below is the single composer controller. */



    /* ================================================================== *
     * § 6 · Send timeline and conversation scroll
     * One controller: card height, the send bridge, and the viewport reveal
     * that follows new rows.
     * ================================================================== */

    /**
     * Event-driven composer transitions: new-line height easing on input and
     * Enter, a ghost of the outgoing text on send, and an entrance for rows
     * added to the chat flow. Listens on input events instead of relying on a
     * ResizeObserver, so growth animations fire even when layout observation
     * is missed.
     * @returns disposer removing listeners and observers.
     */
    function installSendTransitions() {
      // Preflight EVERY capability this controller needs before attaching a
      // single listener: the apply() wrapper can only dispose what was
      // returned, so a mid-install throw (e.g. ResizeObserver constructed in
      // bindCard) would otherwise leak the document listeners below.
      if (typeof document === 'undefined' || !hasRaf() || !hasResizeObserver() || !hasAnimate()) {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      const off = () => motionOff() || chatOff() || isReduced(reduce)
      const ime = createImeGuard()
      let flowObserver = null
      let flowRecordsHandler = null
      let stageCharObserver = null
      let gateObserver = null
      let onReduceChange = null
      let flowFrame = 0
      let flowTries = 0
      let boundFlowEl = null
      // Active send-ghost cleanup (also invoked by the disposer).
      let sendCleanup = null
      // Entrances are JS-owned: one engine per controller, disposed with it.
      const rowMotion = createMotionEngine()
      const enteredRows = new WeakSet()

      function card() { return document.querySelector('[data-composer-card]') }

      /* ------------------------------------------------------------------ *
       * Send flow bridge.
       *
       * Geometry fact: the composer seat is the last flex item of the scroll
       * body, so its height is part of the scroll content. When the draft is
       * cleared the card collapses by `d`, the content shrinks by `d`, and a
       * reader parked at the floor gets scrollTop clamped down by `d` — the
       * transcript is dragged downward before the new row pushes it back up.
       *
       * The bridge runs in three phases:
       *   1. hold   — a spacer above the seat replaces exactly the height the
       *               card loses, so the content height never changes while the
       *               card shrinks; the viewport is pinned to its pre-send
       *               position so neither the app's follow nor a clamp can move
       *               it. Net motion: none.
       *   2. land   — the new user row arrives; its height is recorded and the
       *               hold continues until the collapse stops changing (the
       *               reveal is deferred, so it cannot race the release).
       *   3. settle — the spacer is paid back in one frame, leaving a residual
       *               only when the row is shorter than the reclaimed height
       *               (then the flow holds still instead of moving down), and
       *               one upward glide runs from the held position to the floor.
       * The reservation itself runs for every send, floor or history alike; the
       * viewport pin and the settling glide only happen when the reader was at
       * the floor, so sending from history leaves the view exactly where it was.
       * ------------------------------------------------------------------ */
      /* ------------------------------------------------------------------ *
       * Row stage (the "outer box" playback).
       *
       * When a live turn adds DOM, the element enters at zero height and grows
       * to its laid-out size with the same catch-up law the text blocks use.
       * The inside is laid out normally the whole time, so every measurement
       * (markdown reflow, tool output, images) is already final when playback
       * starts, and nothing below the element moves while it plays.
       *
       * The element itself is the box: the host and this bundle both select
       * rows as direct children (`[data-slot=flow] > [data-chat-flow-kind]`),
       * so an extra wrapper would break layout and grouping. Height is the box.
       *
       * The bottom edge carries a fade that is animated, not set once:
       *   - a 25px band appears over 150ms while the content grows;
       *   - it is only used when the element is taller than 100px, so small
       *     rows simply appear;
       *   - once the height matches the content the band shrinks to zero over
       *     220ms, hugging the bottom, and only then are the inline styles
       *     removed. Nothing outlives the playback, and a teardown mid-flight
       *     clears the same styles without touching the DOM.
       * ------------------------------------------------------------------ */
      const stage = {
        /** @type {Map<Element, { total: number, revealed: number, phase: 'grow'|'hold'|'fade', fade: number, fadeFrom: number, fadeAt: number, fadeOn: boolean }>} */
        items: new Map(),
        frame: 0,
        lastTs: 0,
        /** Bridge spacer still owed to the element that is growing. */
        owed: null,
        /** Staged elements whose content changed since the last measurement. */
        dirty: new Set(),
        /** Candidates waiting for the next batch pass. */
        queued: new Set(),
        /** Candidates that arrived as a tail append of the current turn. */
        tail: new Set(),
      }

      /** How long a send gesture counts as "this row is ours" for the stage. */
      const SEND_WINDOW_MS = 4000

      /** Throttles the "not live" log line; the host can re-render in bursts. */
      let lastSkipDiag = 0

      const STAGE_TAU = 110
      const STAGE_MIN_RATE = 0.12
      const STAGE_SNAP = 0.4
      /**
       * How long a row takes to grow from zero the first time it is painted.
       *
       * Not scaled by the motion setting: the stage is the one controller whose
       * length is also the length of the host's own follow, and a row that
       * outlives its follow leaves the transcript parked mid-growth.
       */
      const STAGE_ENTER_MS = 320
      /** Height of the bottom fade band. */
      const STAGE_FADE_PX = 25
      /** Below this box height the fade is not worth painting. */
      const STAGE_FADE_MIN = 100
      /** Intro ramp of the band. */
      const STAGE_FADE_IN = 150
      /** Outro of the band once the box reached its content height. */
      const STAGE_FADE_OUT = 220
      /** A held row releases itself if the host never clears its live markers. */
      const STAGE_HOLD_MAX = 120000

      /**
       * The composer collapse. One duration and one curve, shared by the draft
       * scrollport, the bridge spacer and the send ghost: three elements that
       * have to move as one box.
       */
      const COLLAPSE_MS = 200
      // The send moment runs on a busy main thread: the host commit just
      // rebuilt the turn. A steep start (the old .22,1,.36,1 curve was 59%
      // done by the second painted frame) turned the 200ms collapse and lift
      // into a one-to-three-frame snap. Spread the movement over the middle of
      // the duration: 18% at 16ms, 39% at 33ms, 59% at 50ms, 86% at 100ms.
      // Ghost lift, wrapper drift, port collapse and spacer share this curve.
      const COLLAPSE_EASE = 'cubic-bezier(0.33, 0.7, 0.25, 1)'

      const STAGED = 'data-dsm-staged'

      /**
       * When the stage last wrote a row height.
       *
       * The host follows every content resize, so a growth write produces a
       * scroll delta of our own making. The live-follow glide must not treat
       * that as a jump to mask — see `onGlideScroll`.
       */
      let stageWroteAt = 0
      /** Scroll height captured at a long-live multi-line send, before the host commit. */
      let sendLazyBaseline = 0

      function stageFade(element, px) {
        // The band saturates after ~150ms and is pinned at 0 through the hold
        // phase, so most passes would re-write the same custom property and
        // invalidate style for nothing. Reading an inline property costs no
        // layout, so the comparison is free.
        const value = `${Math.max(0, px).toFixed(2)}px`
        if (element.style.getPropertyValue('--dsm-stage-fade') === value) return
        if (px > 0.05) {
          if (!element.hasAttribute('data-dsm-stage-band')) element.setAttribute('data-dsm-stage-band', '')
        } else if (element.hasAttribute('data-dsm-stage-band')) {
          element.removeAttribute('data-dsm-stage-band')
        }
        element.style.setProperty('--dsm-stage-fade', value)
      }

      function stageEnd(element) {
        PERF.trace('stage.end', '')
        const ended = stage.items.get(element)
        if (ended !== undefined && DIAG.enabled) diagPush('stage.end', { t: Math.round(ended.total), r: Math.round(ended.revealed) })
        stage.items.delete(element)
        if (stage.items.size === 0) setStageCharacterData(false)
        stage.dirty.delete(element)
        stage.queued.delete(element)
        stage.tail.delete(element)
        // The gap was released at its natural value before this point; the
        // inline copy goes so the host's own rule owns it again. Dropped while
        // the marker (and with it `transition: none`) is still on the row, so no
        // transition can start on the way out.
        element.style.removeProperty('margin-top')
        element.style.removeProperty('max-height')
        element.removeAttribute(STAGED)
        element.removeAttribute('data-dsm-stage-band')
        // `height` is never written by this controller: the host's own fold
        // batch owns it inline on a row (`height`/`margin-top`/`opacity`), so
        // clearing it here would strand a fold that is mid-flight.
        element.style.removeProperty('--dsm-stage-fade')
        if (stage.owed !== null && stage.owed.element === element) {
          // The element finished before it could pay the bridge back; release
          // what is left exactly as a residual would be released.
          if (stage.owed.spacer.isConnected) stage.owed.spacer.style.height = `${stage.owed.remaining.toFixed(2)}px`
          releaseResidual = stage.owed.spacer
          stage.owed = null
        }
      }

      /**
       * Release every held row (all of them at turn end, or the older ones when
       * a newer row starts). "Released" only means the row is no longer the
       * tail: it keeps its clamp and its growth pass until it has actually
       * reached its content height, so dropping the clamp can never move it.
       */
      function releaseHeld(except) {
        let changed = false
        for (const [element, item] of stage.items) {
          if (item.phase !== 'hold' || item.released || element === except) continue
          // `item.fade` still holds whatever the growth pass last ramped the
          // band to, and the hold branch pins the band at 0 without resetting
          // it. Starting the retire animation from that stale value painted a
          // 25px transparent strip across the bottom of a row that had none,
          // then faded it back in over 220ms — the flicker at every new row's
          // boundary. The band is retired with the stage instead.
          item.released = true
          item.fadeOn = false
          item.fade = 0
          stageFade(element, 0)
          changed = true
        }
        if (changed) stageEnsure()
      }

      function stageEnsure() {
        if (stage.frame !== 0) return
        stage.frame = requestAnimationFrame(stageTick)
      }

      /**
       * Adopt a row that was already streaming before this controller bound to
       * it (page reload, or switching back into an in-progress conversation).
       * The row keeps its current height — nothing is replayed from zero — and
       * enters the same hold/grow loop, so later text keeps animating.
       */
      function adoptLiveRow() {
        if (off() || !turnActive() || stage.items.size > 0) return
        const flow = boundFlowEl
        if (flow === null || !flow.isConnected) return
        let row = null
        const streaming = flow.querySelectorAll('[data-streaming]')
        for (const node of streaming) {
          const candidate = node.closest('[data-chat-flow-kind]')
          if (candidate !== null && flow.contains(candidate)) row = candidate
        }
        if (row === null) {
          const rows = flow.querySelectorAll('[data-chat-flow-kind]')
          if (rows.length > 0) row = rows[rows.length - 1]
        }
        if (row === null || stage.items.has(row)) return
        const height = row.getBoundingClientRect().height
        const total = Math.max(height, row.scrollHeight)
        // A fresh row is about to play from zero through the queue; adopting
        // it here would skip that entrance. During a switch window every row
        // is existing/live content, including a short early streaming row, so
        // the 80px gate only applies outside that window.
        const switching = switchAt !== 0 && performance.now() - switchAt < 3000
        if ((!switching && height < 80) || total < 12) return
        row.setAttribute(STAGED, '')
        row.style.maxHeight = `${height.toFixed(2)}px`
        stageFade(row, 0)
        // The row is already laid out, gap included: nothing to bring in.
        const gap = gapOf(row)
        stage.items.set(row, {
          total,
          revealed: height,
          measuredAt: performance.now(),
          phase: 'hold',
          holdAt: performance.now(),
          // Already laid out at its full height: nothing to enter.
          entered: true,
          enterAt: 0,
          enterFrom: 0,
          enterTotal: 0,
          fade: 0,
          fadeFrom: 0,
          fadeAt: 0,
          fadeOn: total > STAGE_FADE_MIN,
          gap,
          gapShown: gap,
          gapKnown: true,
        })
        setStageCharacterData(true)
        PERF.trace('stage.adopt', `${row.getAttribute('data-chat-flow-kind') || 'row'} ${height.toFixed(0)}px`)
        stageEnsure()
      }

      function stageTick(now) {
        stage.frame = 0
        PERF.frame('stage')
        const stageDone = PERF.mark('stage:frame')
        let alive = false
        try {
        if (off()) {
          // The master/chat/reduced switch can change mid-flight. Release the
          // clamps and stop this loop now instead of finishing the timeline
          // (or holding the tail) after motion was turned off.
          stageClearAll()
          return
        }
        const dt = stage.lastTs === 0 ? 16 : Math.min(64, Math.max(0, now - stage.lastTs))
        stage.lastTs = now
        // One write per frame, not one per 32ms.
        //
        // The 32ms batch halved the layout passes, but the host follows every
        // content resize, so it turned the follow into a 30Hz staircase: the
        // transcript advanced in visible steps while the reader was looking at
        // the tail. The writes are already integer-rounded and skipped when the
        // value did not change, so a frame that cannot move the box by a whole
        // pixel costs one string compare and no layout.
        const stepDt = dt
        // Read pass: take every due height measurement BEFORE the first style
        // write below. With two dirty rows (a released held row plus the new
        // tail) the old in-loop measurement read the second row after writing
        // the first, forcing a second full layout in the same frame. The
        // schedule, 80ms budget and clamped scrollHeight read are unchanged;
        // only their order is now reads-then-writes.
        let measured = null
        for (const [element, item] of stage.items) {
          if (!element.isConnected) continue
          if (item.phase !== 'grow' && item.phase !== 'hold') continue
          if (!stage.dirty.has(element) || now - item.measuredAt < 80) continue
          stage.dirty.delete(element)
          item.measuredAt = now
          PERF.read('stage:measure')
          if (measured === null) measured = new Map()
          measured.set(element, element.scrollHeight)
        }
        for (const [element, item] of stage.items) {
          if (!element.isConnected) {
            stageEnd(element)
            continue
          }
          if (item.phase === 'grow' || item.phase === 'hold') {
            // The target is re-measured only when the element's subtree
            // actually changed (the flow observer flags it) and at most every
            // 80ms. Reading layout every frame was the single most expensive
            // thing in the sampler: one scrollHeight read forces a full layout
            // of the transcript (~1ms here, 30ms on a long one).
            if (measured !== null && measured.has(element)) {
              // Same reasoning as the text blocks: read the content height
              // through the clamp instead of lifting it. A lifted clamp briefly
              // makes the transcript taller than what is on screen, and anything
              // reading the floor in that window scrolls up before the clamp is
              // restored.
              const natural = measured.get(element)
              if (natural > 0 && natural > item.revealed) item.total = natural
            } else if (stage.dirty.has(element)) {
              // Too soon to re-measure. Keep the pass alive: a held row has no
              // other trigger, and dropping the frame here would leave its new
              // text clipped until the model mutates the DOM again.
              alive = true
            }
            const total = Math.max(item.total, item.revealed)
            if (!item.fadeOn && total > STAGE_FADE_MIN) item.fadeOn = true
            // Once the 320ms entrance is complete, hand a live tail row to
            // Reserve & Lag even while catch-up growth is still pending. The
            // old clamp is removed now; its unrevealed remainder becomes the
            // initial compositor lag, so the visible top-anchored slice does
            // not move at the handoff. Waiting for the clamp to "settle" never
            // happens during fast streaming (chunks keep it catching up) and
            // blocked the zero-layout streaming path entirely.
            const unrevealed = Math.max(0, total - item.revealed)
            if (item.entered === true && total > 0 && unrevealed > 0.5
              && reserveTailEligible(element)) {
              item.revealed = total
              switchToReserveTail(element, item, unrevealed)
              continue
            }
            // The gap is eased on the same pass as the height, so the row's
            // whole vertical contribution grows as one motion (see gapOf).
            // Keep the minimum-rate floor in real time (the old per-frame 0.12
            // made 120 Hz run twice as fast as 60 Hz).
            const minRate = 1 - Math.pow(1 - STAGE_MIN_RATE, stepDt / 16.6667)
            const rate = Math.min(1, Math.max(revealRate(total, stepDt), minRate))
            const gap = item.gap ?? 0
            item.gapShown = (item.gapShown ?? 0) + (gap - (item.gapShown ?? 0)) * rate
            if (Math.abs(gap - item.gapShown) < 0.2) item.gapShown = gap
            const gapText = `${Math.round(item.gapShown)}px`
            if (element.style.marginTop !== gapText) element.style.marginTop = gapText
            if (item.fadeOn) {
              // The band saturates at 25px within 150ms and then holds for the
              // rest of the growth. Re-writing the same custom property every
              // frame invalidated style and repainted the row's mask for the
              // whole playback; only a change of a whole pixel is a change.
              const next = Math.min(STAGE_FADE_PX, item.fade + (dt / STAGE_FADE_IN) * STAGE_FADE_PX)
              if (Math.round(next) !== Math.round(item.fade)) stageFade(element, next)
              item.fade = next
            }
            const pending = total - item.revealed
            if (pending > STAGE_SNAP) {
              item.phase = 'grow'
              // The first growth of a row is an entrance, not a follow. The
              // catch-up law below is fastest at t=0 (it is an exponential), so
              // a row that entered it revealed 12% of its height in the very
              // first painted frame: on the user bubble that was a ~10px slice
              // of its top edge followed by a slow crawl — a cut, not growth.
              // An entrance runs one ease-in-out envelope from zero instead, so
              // its first frames move a fraction of a pixel and the row is never
              // painted taller than it earned. Every later growth of the same
              // row (text arriving in a held row) stays on the catch-up law: it
              // is following content, not entering.
              if (item.entered !== true) {
                if (item.enterAt === 0) {
                  item.enterAt = now
                  item.enterFrom = item.revealed
                  item.enterTotal = total
                }
                const span = item.enterTotal - item.enterFrom
                const elapsed = Math.max(0, now - item.enterAt)
                const progress = Math.min(1, elapsed / STAGE_ENTER_MS)
                if (span > 0) {
                  const eased = 0.5 - 0.5 * Math.cos(Math.PI * progress)
                  const wanted = item.enterFrom + span * eased
                  if (wanted > item.revealed) item.revealed = Math.min(total, wanted)
                }
                if (progress >= 1) {
                  item.entered = true
                  item.enterAt = 0
                }
              } else {
                item.revealed = Math.min(total, item.revealed + pending * rate)
              }
              // Whole pixels: a fractional clamp re-lays-out the row and
              // everything under it on half-pixel boundaries every pass, which
              // is what makes the text shimmer while it grows.
              const next = `${Math.round(item.revealed)}px`
              if (element.style.maxHeight !== next) {
                element.style.maxHeight = next
                stageWroteAt = now
              }
              stagePayOwed(element, item)
              alive = true
              continue
            }
            // A live row keeps its clamp at the current content height: the
            // model can still append text to the same row, and releasing now
            // would make the next paragraph pop. The row stays managed until
            // the turn ends (or a newer row takes over).
            if (!item.released && item.entered === true && total > 0
              && reserveTailEligible(element)) {
              item.revealed = total
              item.gapShown = gap
              switchToReserveTail(element, item)
              continue
            }
            if (!item.released && turnActive() && element.hasAttribute('data-chat-flow-kind')
              && now - (item.holdAt ?? now) < STAGE_HOLD_MAX) {
              item.revealed = total
              item.phase = 'hold'
              item.holdAt = item.holdAt ?? now
              const held = `${Math.round(total)}px`
              if (element.style.maxHeight !== held) {
                element.style.maxHeight = held
                stageWroteAt = now
              }
              // Only when the band is actually up. A held row is re-pinned on
              // every frame of an answer, and writing an identical custom
              // property each time invalidates style — and, because the row is
              // masked, repaints its mask — for the whole length of the turn.
              if (item.fade !== 0) {
                item.fade = 0
                stageFade(element, 0)
              }
              // Let the gap finish converging while held. The old hold branch
              // stopped the rAF here, leaving e.g. margin-top at 11px instead
              // of the host's 12px target.
              const gapTarget = item.gap ?? 0
              const gapNow = item.gapShown ?? 0
              if (Math.abs(gapTarget - gapNow) >= 0.2) {
                item.gapShown = gapNow + (gapTarget - gapNow) * rate
                const nextGap = `${Math.round(item.gapShown)}px`
                if (element.style.marginTop !== nextGap) element.style.marginTop = nextGap
                alive = true
              } else if (Math.round(gapNow) !== Math.round(gapTarget)) {
                item.gapShown = gapTarget
                const nextGap = `${Math.round(gapTarget)}px`
                if (element.style.marginTop !== nextGap) element.style.marginTop = nextGap
              }
              stagePayOwed(element, item)
              continue
            }
            // Do not drop the clamp while a recent text/child mutation has not
            // been measured yet (80ms throttle). It kept a stale, smaller total
            // and released the row at that height; once measured, growth
            // continues from live geometry instead of snapping.
            if (stage.dirty.has(element)) {
              alive = true
              continue
            }
            // Reached the content height: release the clamp (auto height is the
            // same number, so nothing moves) and retire the band.
            item.revealed = total
            // Release the gap at its natural value first: dropping the inline
            // margin must not move the row either.
            if (item.gapShown !== gap) {
              item.gapShown = gap
              element.style.marginTop = `${Math.round(gap)}px`
            }
            element.style.removeProperty('max-height')
            item.phase = 'fade'
            item.fadeFrom = item.fade
            item.fadeAt = now
            stagePayOwed(element, item)
            alive = true
            continue
          }
          const elapsed = now - item.fadeAt
          const progress = Math.min(1, elapsed / STAGE_FADE_OUT)
          const fade = item.fadeFrom * (1 - progress)
          if (progress >= 1 || fade <= 0.2) {
            stageEnd(element)
            continue
          }
          stageFade(element, fade)
          alive = true
        }
        if (alive) stage.frame = requestAnimationFrame(stageTick)
        else stage.lastTs = 0
        } catch (error) {
          // A throw inside the playback used to end the frame loop for the rest
          // of the session while leaving every staged row clamped, which reads
          // exactly like "the row froze showing its top edge and every later
          // animation stopped". Release the clamps instead of holding them, and
          // keep the reason where it can be read afterwards.
          if (DIAG.enabled) diagPush('stage.threw', {
            m: String((error && error.message) || error),
            s: String((error && error.stack) || '').slice(0, 600),
            items: stage.items.size,
          })
          stageClearAll()
        } finally { stageDone() }
      }

      /** Keep the content height constant while the bridge spacer is owed. */
      function stagePayOwed(element, item) {
        if (stage.owed === null || stage.owed.element !== element) return
        const remaining = Math.max(0, stage.owed.drop - item.revealed)
        stage.owed.remaining = remaining
        if (remaining <= 0.5) {
          if (stage.owed.spacer.isConnected) stage.owed.spacer.remove()
          stage.owed = null
          return
        }
        if (stage.owed.spacer.isConnected) {
          const next = `${Math.round(remaining)}px`
          if (stage.owed.spacer.style.height !== next) stage.owed.spacer.style.height = next
        }
      }

      /** Stop observing the held row; any already-committed reveal lag decays on its own. */
      function stopReserveTail() {
        if (reserveTail === null) return
        const current = reserveTail
        reserveTail = null
        try { current.element.removeAttribute('data-dsm-reserve') } catch { /* gone */ }
        if (current.ownMargin === true) {
          try { current.element.style.removeProperty('margin-top') } catch { /* gone */ }
        }
        try { current.ro.disconnect() } catch { /* already gone */ }
      }

      /**
       * Whether the held tail row may switch from a per-frame max-height clamp
       * to the layout-static Reserve & Lag path. Only at the floor: there the
       * host follows every committed height with scrollTop and the compositor
       * translate exactly reproduces the old visible reveal. Off the floor the
       * content below the growing row would jump, so that path keeps the
       * existing clamp.
       */
      function reserveTailEligible(element) {
        if (off() || followOff() || document.hidden || glideMode !== 'style') return false
        if (glideFlow === null || !glideFlow.isConnected || glideBox === null || !glideBox.isConnected) return false
        if (glideScroller === null || !glideScroller.isConnected || scrollEl !== glideScroller) return false
        if (bridge !== null || pendingBridge !== null || !turnActive()) return false
        if (!element.hasAttribute('data-chat-flow-kind') || element.hasAttribute('data-chat-motion')) return false
        if (glidePointer || performance.now() < glideUserUntil) return false
        for (let sibling = element.nextElementSibling; sibling !== null; sibling = sibling.nextElementSibling) {
          if (!sibling.hasAttribute('hidden') && sibling.hasAttribute('data-chat-flow-kind')) return false
        }
        return floorOf(glideScroller) - readTop(glideScroller) <= 12
      }

      /**
       * Enter Reserve & Lag for a fully revealed held row.
       *
       * The row keeps its natural layout. Each later text commit is measured
       * by a ResizeObserver after layout and before paint; its delta is added
       * to the single compositor flow translate and then eased out on the same
       * calibrated reveal law as the old max-height clamp. No per-frame max-
       * height/margin writes, no forced scrollHeight reads, no repeated
       * whole-transcript relayout while a long answer streams.
       */
      /** Feed one committed height delta into the compositor reveal or its rAF fallback. */
      function addReserveLag(delta) {
        if (!(delta > 0.5)) return
        reserveWroteAt = performance.now()
        if (animateReserveLag(delta)) return
        revealLag += delta
        if (glideFrame === 0) {
          glideLast = 0
          glideFrame = requestAnimationFrame(glideStep)
        }
      }

      /** Observe the reserve row's natural layout height; no geometry is read in JS. */
      function beginReserveObservation(element, initialHeight, ownMargin = false) {
        if (typeof ResizeObserver !== 'function') return null
        const entryRef = { element, height: initialHeight, ro: null, primed: false, ownMargin }
        const observer = new ResizeObserver(entries => {
          if (reserveTail !== entryRef) return
          const entry = entries[entries.length - 1]
          let size = 0
          const box = entry !== undefined ? entry.borderBoxSize : null
          if (box !== null && box !== undefined) {
            const first = box[0] ?? box
            size = typeof first.blockSize === 'number' ? first.blockSize : 0
          }
          if (!(size > 0.5) || !Number.isFinite(size)) {
            try { size = element.getBoundingClientRect().height } catch { return }
          }
          maybeSwitchRevealToRow(element)
          if (!entryRef.primed) {
            entryRef.primed = true
            const extra = size - entryRef.height
            entryRef.height = size
            if (extra > 0.5) addReserveLag(extra)
            return
          }
          if (off() || followOff() || document.hidden || !element.isConnected
            || glideFlow === null || !glideFlow.isConnected) {
            stopReserveTail()
            return
          }
          const delta = size - entryRef.height
          entryRef.height = size
          if (!(delta > 0.5)) return
          PERF.trace('reserve.grow', `+${delta.toFixed(1)}`)
          addReserveLag(delta)
        })
        entryRef.ro = observer
        reserveTail = entryRef
        element.setAttribute('data-dsm-reserve', '')
        try { observer.observe(element, { box: 'border-box' }) } catch { observer.observe(element) }
        return entryRef
      }

      function switchToReserveTail(element, item, initialLag = 0) {
        stopReserveTail()
        if (reserveTarget !== null) {
          cancelReserveAnimations()
          reserveTarget = null
        }
        const initial = Math.max(0, item.total)
        stageEnd(element)
        if (typeof ResizeObserver !== 'function') return
        if (initialLag > 0.5) addReserveLag(initialLag)
        beginReserveObservation(element, initial)
        PERF.trace('reserve.begin', `${element.getAttribute('data-chat-flow-kind') || 'row'} ${Math.round(initial)}px`)
      }

      /**
       * Start the live assistant row directly in the reserve path: natural
       * layout once, initial lag held on the flow column, then one composited
       * 320ms cosine reveal. This replaces the per-frame max-height clamp for
       * the signature answer entrance; other row kinds keep the legacy stage.
       */
      function startReserveEntrance(element, total, gap) {
        stopReserveTail()
        if (reserveTarget !== null) {
          cancelReserveAnimations()
          reserveTarget = null
        }
        if (!canAnimateReveal()) return false
        const initial = Math.max(0, total)
        const margin = Math.max(0, gap)
        try {
          element.style.marginTop = `${margin}px`
          beginReserveObservation(element, initial, true)
          if (reserveTail === null) return false
          const lag = initial + margin
          // The entrance's own compositor track cancels the host's follow of
          // this same growth. Mark the scroll as ours before it is dispatched;
          // without this, onGlideScroll also adds the delta to the live
          // follower and both compensations stack (the answer pushes the bubble
          // down by another 40px before the two tracks catch up).
          reserveWroteAt = performance.now()
          if (lag > 0.5 && !startEntranceReveal(lag)) {
            stopReserveTail()
            return false
          }
        } catch {
          stopReserveTail()
          return false
        }
        PERF.trace('reserve.enter', `${Math.round(initial)}px`)
        return true
      }

      /** 320ms eased entrance track on the column (or row once it covers the viewport). */
      function startEntranceReveal(totalLag) {
        const target = reserveTarget !== null && reserveTarget.isConnected ? reserveTarget : glideBox
        if (target === null || !target.isConnected || typeof target.animate !== 'function') return false
        if (target === glideBox) dropJsGlideForReserve()
        const start = Math.max(1, Math.round(totalLag))
        const duration = 320
        let animation = null
        try {
          animation = target.animate(
            [{ transform: `translateY(${start}px)` }, { transform: 'translateY(0px)' }],
            { duration, easing: ENTRANCE_EASE, fill: 'forwards' },
          )
        } catch { return false }
        reserveAnims.add(animation)
        reserveTrack = { animation, start, duration, startedAt: performance.now(), target, mode: 'entrance' }
        if (target !== glideBox) {
          reserveRowWill = target
          target.style.willChange = 'transform'
        }
        syncLayerHint()
        const done = () => {
          if (!reserveAnims.delete(animation)) return
          if (reserveTrack !== null && reserveTrack.animation === animation) reserveTrack = null
          if (reserveRowWill === target && reserveAnims.size === 0) {
            try { target.style.removeProperty('will-change') } catch { /* gone */ }
            if (reserveRowWill === target) reserveRowWill = null
          }
          syncLayerHint()
        }
        animation.onfinish = () => {
          done()
          try { animation.cancel() } catch { /* already settled */ }
        }
        animation.oncancel = done
        return true
      }

      /**
       * Only a live turn plays: a session being opened inserts its history as
       * rows too, and those must appear at their natural height. The signals
       * cover the send gesture, streaming text and the tool phase in between.
       */
      let liveUntil = 0
      let liveCheckedAt = 0
      let liveCached = false
      const LIVE_TAIL_MS = 4000

      /**
       * A turn is live while it sends, streams or runs, and for a short tail
       * after that: the turn tail card, the action row and the changed-file
       * card all arrive once streaming has already stopped. Without the window
       * they would pop in while everything around them plays.
       */
      function turnActive() {
        const now = performance.now()
        // A send is unconditionally live. The memo below can still hold a
        // "false" from the typing phase for up to 150ms, and the user bubble is
        // the very first element that arrives after the send — that stale
        // answer is why it never played.
        if (bridge !== null || pendingBridge !== null) {
          liveCached = true
          liveCheckedAt = now
          liveUntil = now + LIVE_TAIL_MS
          return true
        }
        // Three document queries per call was measurable: one send queues 160
        // candidates. The answer cannot change meaningfully within 150ms.
        if (now - liveCheckedAt < 150) return now < liveUntil || liveCached
        liveCheckedAt = now
        // One tree walk, not three: the DOM is large and this runs on a timer.
        liveCached = bridge !== null
          || document.querySelector('[data-streaming], [data-chat-running], [data-holding]') !== null
        if (liveCached) liveUntil = now + LIVE_TAIL_MS
        return liveCached || now < liveUntil
      }

      /**
       * The transcript is everything inside the conversation scroller that is
       * not the composer or the header: rows, the turn tail, tool displays.
       */
      function inTranscript(element) {
        if (element.closest('[data-composer-seat], [data-slot="conversation.composer.bar"], header[data-window-drag]') !== null) return false
        return element.closest('[data-conversation-scroll], [data-conversation-content], [data-slot="conversation.chat.flow"], [data-chat-flow]') !== null
      }

      /**
       * Queue a candidate instead of measuring it on the spot.
       *
       * Candidates arrive from the mutation observer, and measuring one forces
       * a layout; staging it then invalidates layout again, so measuring the
       * next candidate forces another full layout. A send queued 160
       * candidates, which is how a single frame reached 40ms. The whole
       * delivery is drained once instead — all reads first, then all writes —
       * so a batch costs one layout at most, and the clamp still lands before
       * paint because the drain runs inside the observer callback.
       */
      function queueStage(element) {
        PERF.count('stage:candidate')
        stage.queued.add(element)
      }

      /**
       * Drain the queue from inside the mutation callback.
       *
       * The clamp used to be scheduled on a rAF. That is one frame late
       * whenever the host mutates during the rendering steps (its own rAF, or
       * a ResizeObserver callback), and one painted frame of the row at full
       * height is the whole bounce: the next frame collapses it, the browser
       * clamps `scrollTop` down by the row's height, the transcript is dragged
       * down, and then 660ms of growth pulls it back up.
       *
       * A MutationObserver callback is a microtask, so it runs before the next
       * paint no matter where the mutation came from. Batching is unchanged:
       * one drain per delivery, all reads first, then all writes.
       */
      function drainStageQueue() {
        if (stage.queued.size === 0) return
        flushStageQueue()
      }

      /**
       * Character-data mutations are only needed while a legacy clamped row
       * is growing (it has to re-measure its scrollHeight). Reserve & Lag rows
       * are observed by ResizeObserver instead, so streaming text no longer
       * triggers a document-wide characterData callback at all. Structural
       * childList records stay on the always-on root observer.
       */
      function setStageCharacterData(on) {
        if (on) {
          if (stageCharObserver === null && typeof MutationObserver === 'function') {
            stageCharObserver = new MutationObserver(records => {
              if (flowRecordsHandler !== null) flowRecordsHandler(records)
            })
            stageCharObserver.observe(document.documentElement, { characterData: true, subtree: true })
          }
        } else if (stageCharObserver !== null) {
          stageCharObserver.disconnect()
          stageCharObserver = null
        }
      }

      /**
       * The gap the host puts above this row, in px.
       *
       * The stage clamps a `max-height`, so it holds the border box and nothing
       * else — while the host expresses the flow gap as `margin-top` on the row
       * itself (4px by default, 12/16px at a turn boundary, larger around a
       * steering batch) and only gives it to a row that has content. That
       * margin is the one vertical contribution a clamped row still makes, and
       * it must be owned here or the transcript is pushed on a clock of its own
       * (the host transitions it over 160ms during a live turn).
       *
       * The value is read from the used margin, never reconstructed: the host
       * derives it from a general-sibling rule, an `:empty` exclusion and a
       * per-row custom property, and a second copy of that rule would drift.
       *
       * @param {Element} element - direct child of the flow column.
       * @param {boolean} [inline] - lift the inline copy first, for a row whose
       *   gap was not known when it entered the stage.
       * @returns {number} px, 0 when the host applies none.
       */
      function gapOf(element, inline = false) {
        let cache = null
        if (inline) {
          cache = element.style.getPropertyValue('margin-top')
          element.style.removeProperty('margin-top')
        }
        let value = 0
        try { value = Number.parseFloat(getComputedStyle(element).marginTop) } catch { /* no style */ }
        if (cache !== null) element.style.setProperty('margin-top', cache === '' ? '0px' : cache)
        return Number.isFinite(value) && value > 0 ? value : 0
      }

      /**
       * A row the host has committed without its content yet.
       *
       * The host's gap rule excludes exactly this state, which is why a row is
       * inserted with no gap and gets one a commit later — and why a gap read
       * taken too early reports zero and must not be trusted.
       */
      const isBlankRow = node => node.matches(':is(:empty, :has(> [data-slot="conversation.chat.node"]:empty))')

      function flushStageQueue() {
        const candidates = [...stage.queued]
        // Snapshot and drop the tail marks with the batch: they only describe
        // this delivery.
        const tailNow = new Set(stage.tail)
        stage.queued.clear()
        stage.tail.clear()
        if (candidates.length === 0) return
        if (off()) { PERF.trace('stage.skip', 'motion off'); return }
        if (!turnActive()) {
          // One fresh reading before giving up. The memo can hold a "false"
          // from the typing phase for 150ms, and that stale answer is what used
          // to send this batch to a retry frame — where the rows were clamped a
          // frame AFTER they had already been painted at full height, and the
          // clamp pulled the whole transcript up by their height. If the turn is
          // genuinely not live (a history load) the rows simply appear at their
          // natural height: no entrance is always better than a late one.
          liveCheckedAt = 0
          // A send is a send even before anything on screen says so. The echo
          // row is committed by the gesture, on a transcript that has no
          // `[data-streaming]` / `[data-chat-running]` marker yet, and with the
          // bridge closed again by the time the row lands. Without its own
          // claim that row was painted at full height and the follow jumped by
          // exactly its height in a single frame — the stutter felt right after
          // sending, in the input box.
          const claimed = sendSignal.recent(SEND_WINDOW_MS)
          if (!turnActive() && !(claimed && candidates.some(element => tailNow.has(element)))) {
            PERF.trace('stage.skip', `not live (${candidates.length})`)
            const now = performance.now()
            if (now - lastSkipDiag >= 500) {
              lastSkipDiag = now
              if (DIAG.enabled) diagPush('batch.skip', { c: candidates.length, claimed: claimed ? 1 : 0, tail: tailNow.size })
            }
            return
          }
        }
        const ready = []
        // Reason strings are only useful to the opt-in field recorder. Keep
        // them off the normal streaming path instead of allocating a label
        // and a reason entry for every DOM mutation.
        const why = DIAG.enabled ? [] : null
        for (const element of candidates) {
          const label = why === null ? '' : (element.getAttribute('data-chat-flow-kind') || element.tagName).slice(0, 12)
          if (stage.items.has(element) || element.hasAttribute(STAGED)) { why?.push(label + ':staged'); continue }
          if (!element.isConnected) { why?.push(label + ':gone'); continue }
          if (!inTranscript(element)) { why?.push(label + ':outside'); PERF.trace('stage.skip', 'not transcript'); continue }
          if (element.hasAttribute('data-dsm-first-token')) { why?.push(label + ':token'); continue }
          if (element.hasAttribute('data-dsm-send-spacer')) { why?.push(label + ':spacer'); continue }
          // The host's own fold batch owns this row's height inline; a second
          // clamp on it would fight the transition and strand its cleanup.
          if (element.hasAttribute('data-chat-motion')) { why?.push(label + ':hostfold'); PERF.trace('stage.skip', 'host fold'); continue }
          // An element inside one already playing would be clipped twice.
          if (element.parentElement !== null && element.parentElement.closest(`[${STAGED}]`) !== null) { why?.push(label + ':inner'); continue }
          // A node inside a row is content, not a row. Clamping it shrinks the
          // parent row and then grows it back — the jitter seen when an answer
          // is appended. Rows and top-level cards play; text blocks inside a
          // row belong to the paragraph reveal.
          if (!element.hasAttribute('data-chat-flow-kind')
            && element.closest('[data-chat-flow-kind]') !== null) {
            why?.push(label + ':inrow')
            PERF.trace('stage.skip', 'inside a row')
            continue
          }
          ready.push(element)
          why?.push(label + ':ok')
        }
        // A skipped delivery can repeat hundreds of times a second while the
        // host re-renders; the log is a ring buffer, and flooding it evicts the
        // send timeline this exists for.
        if (why !== null) diagPush('batch', { c: candidates.length, r: ready.length, why: why.slice(0, 8) })
        if (ready.length === 0) return
        // Read pass: no writes between these, so only the first read can force
        // a layout.
        const heights = ready.map(element => Math.max(element.getBoundingClientRect().height, element.scrollHeight))
        const gaps = ready.map(element => gapOf(element))
        // Write pass.
        // Long-context fast path: while auto lazy is live the transcript is
        // already hundreds of rows deep. Animating the echo/context/process
        // rows by max-height + margin writes makes every one of those frames
        // relayout the column and drive the host's scroll followers; the
        // user's bubble also lands much sooner when it simply keeps its real
        // height and plays the compositor-only X settle. Only the streaming
        // answer row still uses Reserve & Lag (a transform track).
        const longLive = document.documentElement.dataset.dsmLazyLive === 'on'
        for (let index = 0; index < ready.length; index += 1) {
          const element = ready[index]
          const row = element.hasAttribute('data-chat-flow-kind')
          // The host's immediate user bubble (`[data-submission-echo]`) is a
          // transient direct child of the flow, not a flow-kind row. It is
          // inserted first, with the canonical user row following ~150ms
          // later. Pre-compensate its height with the same compositor column
          // translate as the answer entrance: the host's follow then moves the
          // real scroll while the column holds still, and the track eases the
          // two apart. Waiting for the scroll event is one painted frame too
          // late — the top of the bubble was already cut by then.
          const quickSend = document.documentElement.dataset.dsmSendQuick === 'on'
          if (longLive && quickSend && row) {
            const kind = element.getAttribute('data-chat-flow-kind')
            if (kind === 'assistant-step') {
              // The answer takes over through Reserve & Lag; stop folding
              // generic row deltas or both would move the column.
              delete document.documentElement.dataset.dsmSendQuick
              sendLazyBaseline = 0
            } else if (sendLazyBaseline > 0 && scrollEl !== null) {
              const extra = scrollEl.scrollHeight - sendLazyBaseline
              if (extra > 0.5 && extra < 400) {
                sendLazyBaseline = scrollEl.scrollHeight
                if (glideBox === null || !glideBox.isConnected) { bindFlow(); attachGlide() }
                const carried = reserveTrack !== null
                  ? reserveTrackLag(performance.now() - reserveTrack.startedAt) : 0
                cancelReserveAnimations()
                reserveTarget = null
                reserveWroteAt = performance.now()
                startRevealTrack(carried + extra)
              }
            }
          }
          if (longLive && element.hasAttribute('data-submission-echo')) {
            let lag = Math.max(0, heights[index]) + Math.max(0, gaps[index])
            // Quick-collapse sends let the host shrink the composer in the same
            // commit. The net scrollHeight jump is then smaller than the row
            // alone (120px row − 40px composer = +80px); using row+gap here
            // would over-compensate by exactly the composer drop.
            if (sendLazyBaseline > 0 && scrollEl !== null) {
              const measured = scrollEl.scrollHeight - sendLazyBaseline
              sendLazyBaseline = 0
              if (measured > 0.5 && measured < 400) lag = measured
            }
            if (glideBox === null || !glideBox.isConnected) { bindFlow(); attachGlide() }
            if (lag > 0.5) {
              cancelReserveAnimations()
              reserveTarget = null
              reserveWroteAt = performance.now()
              startEntranceReveal(lag)
              sendLazyBaseline = scrollEl !== null ? scrollEl.scrollHeight : 0
            }
            continue
          }
          if (row && longLive && element.getAttribute('data-chat-flow-kind') !== 'assistant-step') continue
          if (!row && longLive) continue
          // Tiny rows (action buttons, separators) read better when they simply
          // appear; playing them would just add flicker. A flow row is always
          // played, even when the host inserted it empty and fills it a commit
          // later — that is exactly the case of the user bubble, and the height
          // is then genuinely zero.
          //
          // `Math.max(height, 12)` used to stand in for that zero, and it is
          // the whole "the bubble appears with its top edge already there"
          // defect: the empty row grew its box to 12px (nothing painted yet,
          // so nothing looked wrong), the bubble landed inside a box that was
          // already 12px tall, and its first paint was the top 12px of the
          // bubble — a hard slice — before the growth resumed. A zero total
          // keeps the box clamped at zero, and the batch that fills the row in
          // measures the real height and starts the entrance from there.
          if (row) { beginStage(element, heights[index], gaps[index]); continue }
          // Only block-level cards play outside a row. Icons and inline nodes
          // (svg/path/span inside a tool card) were being staged and animated
          // as if they were content.
          if (!/^(DIV|SECTION|ARTICLE)$/.test(element.tagName)) {
            PERF.trace('stage.skip', `inline ${element.tagName.toLowerCase()}`)
            continue
          }
          if (heights[index] > 40) beginStage(element, heights[index], gaps[index])
          else PERF.trace('stage.skip', `tiny ${heights[index].toFixed(0)}px`)
        }
      }

      function beginStage(element, total, gap) {
        PERF.trace('stage.begin', `${element.getAttribute('data-chat-flow-kind') || element.tagName.toLowerCase()} ${total.toFixed(0)}px`)
        if (DIAG.enabled) diagPush('stage.begin', {
          k: element.getAttribute('data-chat-flow-kind') || element.tagName.toLowerCase(),
          t: Math.round(total),
          g: Math.round(gap),
        })
        // Only the current tail row can still grow; a newer row takes over.
        releaseHeld(element)
        if (element.getAttribute('data-chat-flow-kind') === 'assistant-step' && total > 0
          && reserveTailEligible(element) && startReserveEntrance(element, total, gap)) return
        stopReserveTail()
        element.setAttribute(STAGED, '')
        element.removeAttribute('data-dsm-stage-band')
        // max-height, not height: the element keeps height:auto, so a child's
        // bottom margin still collapses through it exactly as it does when the
        // stage is removed — that is what stops the row from jumping by its
        // margin at the end of the playback.
        element.style.maxHeight = '0px'
        // The clamp is a max-height, so it holds the border box and nothing
        // else. The flow gap is `margin-top` on the row — outside that box —
        // and the host brings it in on a 160ms transition of its own once the
        // row has content. Left alone, a row whose box is pinned at zero still
        // pushes the transcript by up to 16px. The gap is owned here for the
        // duration and eased in with the same pass as the height.
        element.style.marginTop = '0px'
        stageFade(element, 0)
        stage.items.set(element, {
          total,
          revealed: 0,
          measuredAt: 0,
          phase: 'grow',
          /** Set once the entrance envelope landed; later growth follows. */
          entered: false,
          enterAt: 0,
          enterFrom: 0,
          enterTotal: 0,
          fade: 0,
          fadeFrom: 0,
          fadeAt: 0,
          fadeOn: total > STAGE_FADE_MIN,
          gap,
          gapShown: 0,
          // A row committed before its content has no gap yet; the observer
          // re-reads it on the batch that fills the row in.
          gapKnown: gap > 0,
        })
        setStageCharacterData(true)
        stageEnsure()
      }

      function stageClearAll() {
        stopReserveTail()
        for (const element of [...stage.items.keys()]) stageEnd(element)
        stage.items.clear()
        setStageCharacterData(false)
        stage.dirty.clear()
        stage.queued.clear()
        stage.tail.clear()
        if (stage.owed !== null) {
          if (stage.owed.spacer.isConnected) stage.owed.spacer.style.height = `${stage.owed.remaining.toFixed(2)}px`
          releaseResidual = stage.owed.spacer
          stage.owed = null
        }
        if (stage.frame !== 0) {
          cancelAnimationFrame(stage.frame)
          stage.frame = 0
        }
        stage.lastTs = 0
      }

      let bridge = null
      /** What prepareBridge recorded for the microtask that starts the bridge. */
      let pendingBridge = null
      /**
       * Spacer left behind when the new row was shorter than the reclaimed
       * height. It is released on the next upward scroll: at that point the
       * viewport is above the floor, so shrinking the content cannot clamp it,
       * and the leftover gap disappears without any visible jump.
       */
      let releaseResidual = null

      function bridgeSeat() {
        const scroller = document.querySelector('[data-conversation-scroll]')
        if (scroller === null) return null
        return scroller.querySelector('[data-composer-seat]')
      }

      function clearBridge() {
        pendingBridge = null
        dropBridge()
      }

      /**
       * Release the running bridge, leaving a pending reservation alone.
       *
       * `beginBridge` used to call `clearBridge()` — which also nulls
       * `pendingBridge` — and only then read `pendingBridge`. Every send
       * therefore found `prep === null` and returned before inserting the
       * spacer, so the whole reservation (the pin, the payout, the residual,
       * the spacer that keeps the seat height constant) never ran: a send at
       * the floor was accompanied by the collapse's own clamp, which is the
       * transcript moving by exactly the height the card gave back.
       */
      function dropBridge() {
        if (bridge === null) return
        if (bridge.timer !== 0) clearTimeout(bridge.timer)
        if (bridge.settle !== 0) clearTimeout(bridge.settle)
        if (bridge.frame !== 0) cancelAnimationFrame(bridge.frame)
        stopSpacerAnim(bridge)
        if (bridge.spacer.isConnected) bridge.spacer.remove()
        bridge = null
      }

      /**
       * Phase 1: reserve the coming collapse.
       *
       * The reservation runs whether or not the reader is at the floor — the
       * collapse shrinks the scroll content in both cases, and while a reader
       * parked at the floor gets a clamp, a reader a few pixels above it gets
       * the same clamp once the content shrinks past them. Keeping the content
       * height constant is the only way the viewport cannot move.
       *
       * `pinned` records whether the reader was at the floor: only then does
       * the settlement glide the view up to the new tail. Sending from history
       * keeps the view exactly where it was.
       */
      /**
       * Phase 0: remember what the bridge will need, without touching the DOM.
       *
       * This runs inside the keydown handler, and a single forced layout on a
       * long transcript costs ~30ms — measured by the sampler. Nothing here
       * needs the DOM: the card height is already tracked by its
       * ResizeObserver, and scrollTop is a cheap property read. The spacer is
       * inserted later, in the microtask that follows the host commit and
       * still runs before paint, so a cancelled send never inserts anything.
       */
      /** Open the live window explicitly: a send is live even before the host renders a running marker. */
      function markLive() {
        ensureGlide()
        liveCached = true
        liveCheckedAt = performance.now()
        liveUntil = liveCheckedAt + LIVE_TAIL_MS
        syncLiveLazy(true)
      }

      /**
       * Enable content-visibility for offscreen rows only on a long transcript
       * and only while a send/turn is live. The browser then lays out, styles
       * and paints only the rows near the viewport, so a 100k-px transcript no
       * longer pays whole-transcript layout for every commit. Explicit
       * `lazyRows=on` keeps the existing always-on rule; sessions that are
       * short or idle keep native rendering untouched.
       */
      const LAZY_SEEDED = 'data-dsm-lazy-size'
      /**
       * Give every row its real height as the placeholder BEFORE turning on
       * content-visibility:auto.
       *
       * Without this, `contain-intrinsic-size:auto 140px` was used for every
       * offscreen row at the moment the live attribute flipped on: the 400-row
       * transcript's scrollHeight collapsed from ~266k to ~62k, the viewport
       * was clamped/re-pinned, and the send frame paid a giant re-layout.
       * Seeding the real block sizes keeps scrollHeight identical while still
       * allowing the browser to skip style/layout/paint for offscreen rows.
       * Reads are batched before writes so the walk costs one layout at most.
       */
      function seedLazyIntrinsicSizes() {
        if (typeof document === 'undefined') return 0
        const rows = [...document.querySelectorAll(':is([data-slot="conversation.chat.flow"], [data-step-process-content]) > :is([data-chat-flow-kind], [data-chat-group-key])')]
        const sizes = []
        for (const row of rows) {
          if (row.hasAttribute(STAGED)) continue
          const height = row.getBoundingClientRect().height
          if (height > 0.5) sizes.push([row, Math.round(height * 100) / 100])
        }
        for (const [row, height] of sizes) {
          row.style.setProperty('contain-intrinsic-size', `auto ${height}px`)
          row.setAttribute(LAZY_SEEDED, '')
        }
        return sizes.length
      }

      /** Drop the inline intrinsic sizes together with the live lazy layer. */
      function clearLazyIntrinsicSizes() {
        if (typeof document === 'undefined') return
        for (const row of document.querySelectorAll(`[${LAZY_SEEDED}]`)) {
          row.style.removeProperty('contain-intrinsic-size')
          row.removeAttribute(LAZY_SEEDED)
        }
      }

      function syncLiveLazy(live) {
        if (typeof document === 'undefined') return
        const root = document.documentElement
        if (root === null) return
        const flow = boundFlowEl !== null && boundFlowEl.isConnected ? boundFlowEl : currentFlow()
        const long = flow !== null && flow.isConnected && flow.childElementCount >= 48
        const on = live === true && !off() && long && root.dataset.dsmLazyRows !== 'on'
        if (on) {
          if (root.dataset.dsmLazyLive !== 'on') {
            PERF.time('lazy:seed', () => seedLazyIntrinsicSizes())
            root.dataset.dsmLazyLive = 'on'
          }
        } else {
          if (root.hasAttribute('data-dsm-lazy-live')) root.removeAttribute('data-dsm-lazy-live')
          // Explicit lazyRows=on always seeds itself through its own lifecycle;
          // the auto-live layer only cleans the rows it sized.
          if (root.dataset.dsmLazyRows !== 'on') clearLazyIntrinsicSizes()
        }
      }

      function prepareBridge() {
        if (scrollEl === null || !scrollEl.isConnected) {
          const nextScroller = scroller()
          if (nextScroller !== null) attachScroller(nextScroller)
        }
        if (scrollEl === null) return
        pendingBridge = {
          base: lastHeight > 0 ? lastHeight : 0,
          anchor: scrollTopNow(scrollEl),
          pinned: atBottom,
        }
      }

      /** Phase 1 (microtask): reserve the coming collapse. */
      function beginBridge() {
        dropBridge()
        const prep = pendingBridge
        pendingBridge = null
        if (prep === null || scrollEl === null) return
        PERF.trace('bridge.begin', `base=${prep.base.toFixed(0)} drop=${(lastHeight > 0 ? prep.base - lastHeight : 0).toFixed(0)} pinned=${prep.pinned ? 1 : 0}`)
        const seat = bridgeSeat()
        if (seat === null) return
        const spacer = document.createElement('div')
        spacer.setAttribute('data-dsm-send-spacer', '')
        spacer.setAttribute('aria-hidden', 'true')
        spacer.style.cssText = 'flex:0 0 auto;height:0;margin:0;padding:0;pointer-events:none;'
        // Inside the seat, not above it. The seat is the last flex item of the
        // scroll body and its height feeds `--dsh-composer-height`, which the
        // host publishes as an INHERITED registered property on the scrollport
        // and observes with two ResizeObservers. A seat that changes size on
        // every frame of the collapse therefore costs, per frame: a style
        // recalc through the scrollport, a transcript re-measure, and a scroll
        // re-landing. Holding the seat at its pre-send height while the spacer
        // takes up what the card gives back keeps all of that quiet for the
        // whole animation; the spacer moves out to the seat's parent in one
        // step when the collapse settles, so the host pays exactly once.
        seat.insertBefore(spacer, seat.firstChild)
        bridge = {
          spacer,
          seat,
          base: prep.base,
          drop: 0,
          anchor: prep.anchor,
          pinned: prep.pinned,
          rowHeight: 0,
          /** The row that landed, once the flow observer has seen it. */
          rowEl: null,
          landed: false,
          frame: 0,
          settle: 0,
          /** Height animation on the spacer; null when the observer still writes it. */
          spacerAnim: null,
          /** The collapse animation owns `drop` while it runs. */
          animated: false,
          /** Frames spent waiting for the collapse before settling anyway. */
          deferred: 0,
          timer: window.setTimeout(() => finishBridge(false, true), 1200),
        }
      }

      /**
       * Grow the reservation on the collapse's own clock.
       *
       * `drop` is known up front (the pinned height minus the natural one), so
       * the spacer can be animated instead of being re-written from the card's
       * ResizeObserver. The scroll content height therefore never changes for
       * the whole collapse, and the observer stops doing a forced read plus a
       * layout write on every frame of it.
       * @param {number} drop - height the card gives back.
       */
      function animateBridgeSpacer(drop) {
        if (bridge === null || !(drop > 0.5) || !bridge.spacer.isConnected) return
        stopSpacerAnim(bridge)
        // The spacer may already hold part of the reservation: when the host
        // clears an attachment strip in the same commit, the card observer
        // grows it before the draft-port collapse starts. Continue from that
        // height instead of snapping back to zero and re-growing the gap.
        const from = Math.max(0, Math.min(drop, bridge.drop))
        bridge.drop = drop
        bridge.animated = true
        bridge.spacer.style.height = `${from.toFixed(2)}px`
        if (!(drop - from > 0.5)) {
          bridge.spacer.style.height = `${drop.toFixed(2)}px`
          return
        }
        const animation = safeAnimate(bridge.spacer,
          [{ height: `${from.toFixed(2)}px` }, { height: `${drop.toFixed(2)}px` }],
          { duration: COLLAPSE_MS, easing: COLLAPSE_EASE, fill: 'forwards' },
        )
        if (animation === null) {
          bridge.animated = false
          bridge.spacer.style.height = `${drop.toFixed(2)}px`
          return
        }
        bridge.spacerAnim = animation
      }

      /** Drop the spacer's animation so an inline height can take over again. */
      function stopSpacerAnim(current) {
        if (current === null || current === undefined || current.spacerAnim === null) return
        try { current.spacerAnim.cancel() } catch { /* already settled */ }
        current.spacerAnim = null
      }

      /** The one frame holder for the post-send settle. */
      const settleGlide = { frame: 0 }

      function cancelSettleGlide() {
        if (settleGlide.frame === 0) return
        cancelAnimationFrame(settleGlide.frame)
        settleGlide.frame = 0
      }

      /**
       * End a send with the new row fully visible.
       *
       * The reservation keeps the viewport still while the composer collapses,
       * which is right — but the collapse also moves the floor by exactly the
       * height the card gave back, and the new row is the last thing in the
       * scroll content. If anything leaves the viewport short of the floor (the
       * host's own follow is the usual suspect), what the reader gets is a
       * bubble with its bottom half behind the composer: "it shows a slice and
       * then nothing moves", and only when the draft was more than one line,
       * because only then does the composer give any height back.
       *
       * So the end of the send owns its own ending, on the same curve as the
       * back-to-bottom button.
       */
      function settleAtFloor() {
        if (off()) return
        if (scrollEl === null || !scrollEl.isConnected) return
        const from = readTop(scrollEl)
        if (floorOf(scrollEl) - from <= 1) return
        cancelSettleGlide()
        const started = performance.now()
        holdViewport(SEND_GLIDE_MS + 160)
        const step = now => {
          settleGlide.frame = 0
          if (scrollEl === null || !scrollEl.isConnected) return
          if (off()) return
          const progress = Math.min(1, Math.max(0, (now - started) / SEND_GLIDE_MS))
          const eased = progress < 0.5
            ? 4 * progress * progress * progress
            : 1 - Math.pow(-2 * progress + 2, 3) / 2
          const floor = floorOf(scrollEl)
          if (progress >= 1) {
            writeTop(scrollEl, floor)
            atBottom = true
            atBottomAt = performance.now()
            return
          }
          writeTop(scrollEl, from + (floor - from) * eased)
          settleGlide.frame = requestAnimationFrame(step)
        }
        settleGlide.frame = requestAnimationFrame(step)
      }

      /** Track the card's loss and mirror it into the spacer. */
      function trackBridge(height) {
        if (bridge === null) return
        // The collapse animation owns the spacer while it runs; writing the
        // same number from the observer as well only adds a layout.
        if (bridge.animated) return
        if (typeof height !== 'number') {
          const panel = card()
          if (panel === null) { clearBridge(); return }
          height = panel.getBoundingClientRect().height
        }
        const drop = Math.max(0, bridge.base - height)
        PERF.trace('bridge.track', `base=${bridge.base.toFixed(0)} h=${height.toFixed(0)} drop=${drop.toFixed(0)} animated=${bridge.animated ? 1 : 0}`)
        if (Math.abs(drop - bridge.drop) < 0.5) return
        bridge.drop = drop
        bridge.spacer.style.height = `${drop}px`
        // A commit that removes non-draft rows (the attachment strip) lowers
        // the card top immediately. Move the outgoing clone down with it in
        // this same delivery so it stays glued to the editor until the collapse
        // begins; `setDrop(..., true)` writes one transform and reads nothing.
        if (collapseDropSetter !== null) collapseDropSetter(drop, true)
        // Once the row has landed, the collapse tail decides when to settle:
        // release only after the height stops changing.
        if (bridge.landed) scheduleFinish()
      }

      function scheduleFinish() {
        if (bridge === null) return
        if (bridge.settle !== 0) clearTimeout(bridge.settle)
        bridge.settle = window.setTimeout(() => finishBridge(true), 40)
      }

      /** Phase 2 hook: the new row entered the DOM. */
      function landBridge(row, rowHeight) {
        if (bridge === null) return false
        bridge.landed = true
        bridge.rowEl = row
        bridge.rowHeight = Math.max(0, rowHeight)
        scheduleFinish()
        return true
      }

      /**
       * Phase 2: find the new user row in one delivery and hand it to the bridge.
       *
       * The host may insert the row directly or inside a wrapper, so the node
       * and its descendants are both matched — missing it leaves the bridge
       * holding until its timeout, and missing it while the reader is at the
       * floor leaves the viewport short of the tail for the whole send.
       * @param {MutationRecord[]} records - one delivery.
       * @returns {boolean} true when the bridge took over this insertion.
       */
      function landBridgeIfLanded(records) {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1 || !(node instanceof Element)) continue
            const row = node.matches('[data-chat-flow-kind="user"], [data-chat-flow-kind="steering"]')
              ? node
              : node.querySelector('[data-chat-flow-kind="user"], [data-chat-flow-kind="steering"]')
            if (row === null) continue
            const style = getComputedStyle(row)
            return landBridge(row, row.getBoundingClientRect().height
              + (Number.parseFloat(style.marginTop) || 0)
              + (Number.parseFloat(style.marginBottom) || 0))
          }
        }
        return false
      }

      /**
       * Pay the bridge back immediately when the landed row is not owned by
       * the stage (motion off/reduced, or a host-owned row). The row is
       * already at full height in these modes, so waiting for the 40ms finish
       * timer let the spacer paint for extra frames and then disappear in one
       * jump. Updating rowHeight here also covers an initially empty row that
       * filled in a later commit.
       */
      function payUnstagedBridgeNow() {
        if (bridge === null || !bridge.landed || bridge.rowEl === null || !bridge.rowEl.isConnected) return
        const row = bridge.rowEl
        if (row.hasAttribute(STAGED)) return
        const rect = row.getBoundingClientRect()
        if (!(rect.height > 0.5)) return
        const style = getComputedStyle(row)
        bridge.rowHeight = rect.height
          + (Number.parseFloat(style.marginTop) || 0)
          + (Number.parseFloat(style.marginBottom) || 0)
        PERF.trace('bridge.pay', `row=${bridge.rowHeight.toFixed(0)} drop=${bridge.drop.toFixed(0)} pinned=${bridge.pinned ? 1 : 0}`)
        finishBridge(true, false, true)
      }

      /** Phase 3: pay the compensation back, then glide upward once. */
  function finishBridge(settled, expired = false, force = false) {
        if (bridge === null) return
        // The collapse still owns the spacer from the pin until its animation
        // settles; paying the reservation back now would count the same drop
        // twice, or miss it entirely when the collapse starts a frame later
        // than the row. Both flags are cleared by the animation's finish, the
        // draft watch's timeout, or the pin release, so this cannot latch — and
        // the cap keeps a stuck animation from holding the bridge anyway.
    if (!force && (heightAnim !== null || composerPin !== null) && bridge.deferred < 100) {
          bridge.deferred += 1
          if (bridge.settle !== 0) clearTimeout(bridge.settle)
          bridge.settle = window.setTimeout(() => finishBridge(settled), 40)
          return
        }
        const current = bridge
        if (current.timer !== 0) clearTimeout(current.timer)
        if (current.settle !== 0) clearTimeout(current.settle)
        if (current.frame !== 0) cancelAnimationFrame(current.frame)
        bridge = null
        // A queued/steered message (or an otherwise refused send) never lands
        // a transcript row. The 1.2s timeout must release the reservation
        // completely — keeping it as a "residual" left a blank 100px+ gap
        // above the composer and glided the reader into that gap. Remove it
        // over 180ms instead of deleting 100px+ in one frame: shrinking the
        // spacer lets the floor follow smoothly and avoids a clamp jump.
        if (expired && (current.rowEl === null || !current.rowEl.isConnected)) {
          if (current.spacer.isConnected) {
            const spacer = current.spacer
            const height = spacer.getBoundingClientRect().height
            const release = height > 0.5 && hasAnimate()
              ? safeAnimate(spacer, [{ height: `${height.toFixed(2)}px` }, { height: '0px' }], {
                duration: 180, easing: COLLAPSE_EASE, fill: 'forwards',
              })
              : null
            if (release === null) spacer.remove()
            else {
              const done = () => {
                try { release.cancel() } catch { /* settled */ }
                spacer.remove()
              }
              release.onfinish = done
              release.oncancel = () => { spacer.remove() }
            }
          }
          return
        }
        // The reader was parked at the tail and no gesture has taken over since:
        // the send has to end with the new row in view, whatever the host's
        // follow did while the composer was collapsing.
        if (current.pinned && !off() && performance.now() - gestureAt > 400) settleAtFloor()
        // Hand the spacer back at the height it already shows, so releasing the
        // animation cannot collapse it for the frame before the payout starts.
        stopSpacerAnim(current)
        if (current.spacer.isConnected && current.drop > 0.5) {
          current.spacer.style.height = `${current.drop.toFixed(2)}px`
        }
        if (!settled && !(current.drop > 0.5)) {
          // No row ever landed (blocked or aborted emit) and nothing was ever
          // reserved: drop the spacer and let the layout settle itself.
          // A released hold that DID reserve height keeps it as a residual,
          // because the card really collapsed and removing it would shrink
          // the content under a reader parked at the floor.
          if (current.spacer.isConnected) current.spacer.remove()
          return
        }
        // Hand the reservation out of the seat. The scroll content keeps the
        // same height across the move (seat loses `drop`, the spacer before it
        // gains `drop`), so nothing moves; the seat changes size exactly once,
        // which is the one host re-measure this path still pays for.
        if (current.spacer.isConnected && current.seat !== null && current.seat.isConnected
          && current.spacer.parentElement === current.seat
          && current.seat.parentElement !== null) {
          current.seat.parentElement.insertBefore(current.spacer, current.seat)
        }
        // A staged row pays the reservation back as it grows: the spacer shrinks
        // by exactly the height the row reveals, so the content height stays
        // constant until the row has grown past what the composer gave back.
        // Nothing here needs to scroll — the host follows the growth.
        // The landed row may itself be staged, or be wrapped by a staged
        // element; either way the spacer is paid back by that element's growth.
        const stagedAncestor = current.rowEl === null ? null
          : (current.rowEl.hasAttribute('data-dsm-staged')
            ? current.rowEl
            : current.rowEl.closest('[data-dsm-staged]'))
        if (stagedAncestor !== null && stage.items.has(stagedAncestor) && current.drop > 0.5) {
          stage.owed = { spacer: current.spacer, drop: current.drop, element: stagedAncestor, remaining: current.drop }
          return
        }
        const residual = Math.max(0, current.drop - current.rowHeight)
        if (residual > 0.5) {
          // The row is shorter than the reclaimed height: keep the remainder so
          // the flow holds still instead of being dragged down. It is released
          // on the next upward scroll (see `trackScroll`), where releasing can
          // no longer clamp.
          current.spacer.style.height = `${residual}px`
          releaseResidual = current.spacer
        } else if (current.spacer.isConnected) {
          current.spacer.remove()
        }
      }

      /**
       * The send gesture: reserve the collapse, snapshot the draft, and only
       * start the slide once the host has actually committed the send.
       *
       * `event` is the original gesture (keydown or click). The host answers it
       * in the same dispatch — a command or mention popup cancels the send with
       * preventDefault — so the decision is deferred by one microtask, which
       * still runs before the next paint. A blocked send therefore removes the
       * ghost and releases the reservation without a single visible frame.
       */
      /** Attachment-only drafts are real sends in this host. */
      function hasComposerAttachment(panel) {
        const slot = panel.querySelector('[data-slot="conversation.input.attachments"]')
        if (slot === null) return false
        const nodes = [slot, ...slot.querySelectorAll('*')]
        return nodes.some(node => node.getClientRects().length > 0 && (node.children.length === 0 || /IMG|SVG|CANVAS/.test(node.tagName)))
      }

      /**
       * The outgoing draft's lift, isolated from the rest of the send timeline.
       *
       * One compositor-only clone of the editor leaves through the card's top
       * edge. The real editor is NOT hidden with visibility:hidden: that blurs
       * a focused contenteditable, so after Enter the next keystrokes went to
       * <body> and were lost. Instead the card carries a marker that hides
       * only the glyphs, caret and host placeholder; the real editor stays
       * focused and accepting input.
       *
       * The marker is also the ghost's lifetime. The first keystroke,
       * composition, paste or pointer down inside the composer reclaims the
       * field immediately: the clone is removed and the typed text becomes
       * visible in the same task, without touching the composer collapse or
       * the bridge spacer that are already running beneath it.
       *
       * @param {Element} panel - the composer card.
       * @param {DOMRect} cardRect - card geometry measured before the commit.
       * @param {DOMRect} editorRect - real editor geometry in the same layout.
       * @param {CSSStyleDeclaration} editorStyle - computed draft typography.
       * @returns {{ play: () => (((drop: number) => void) | null), dispose: () => void }}
       */
      // The host commits the turn in several React passes right after Enter
      // (measured 100-350ms on a long transcript). A steep 280ms ease-out had
      // already clipped the clone out of the card by ~130ms, leaving the
      // reader staring at a frozen composer until the bubble arrived. Ease in
      // over 380ms: ~11% at 100ms, ~39% at 200ms, ~79% at 300ms. A one-line
      // clone clips out around 300ms (taller drafts a little later), so it
      // stays visibly in motion through the host-commit window and hands
      // over to the bubble/collapse just as it leaves the top edge. The
      // ghost's own marker ends with this one clock.
      const GHOST_LIFT_MS = 380
      const GHOST_EASE = 'cubic-bezier(0.42, 0, 1, 1)'
      const GHOST_MODIFIER_KEYS = new Set([
        'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Fn', 'FnLock', 'OS',
      ])
      const GHOST_RECLAIM_EVENTS = ['keydown', 'beforeinput', 'compositionstart', 'input', 'pointerdown']

      function createSendGhost(panel, cardRect, editorRect, editorStyle) {
        const wrapper = document.createElement('div')
        wrapper.setAttribute('aria-hidden', 'true')
        wrapper.setAttribute('data-dsm-send-overlay', '')
        Object.assign(wrapper.style, {
          position: 'fixed',
          left: `${cardRect.left}px`,
          top: `${cardRect.top}px`,
          width: `${cardRect.width}px`,
          height: `${cardRect.height}px`,
          overflow: 'hidden',
          borderRadius: getComputedStyle(panel).borderRadius,
          pointerEvents: 'none',
          zIndex: '1200',
          // Hidden until the microtask confirms the send, so a cancelled
          // gesture never paints the clone.
          visibility: 'hidden',
        })
        // The clone is taken now, while the draft is still in the editor.
        const clone = PERF.time('enter:clone', () => panel.querySelector('[contenteditable="true"]').cloneNode(true))
        PERF.count('enter:clone-nodes', clone.querySelectorAll('*').length + 1)
        clone.removeAttribute('id')
        clone.setAttribute('aria-hidden', 'true')
        clone.setAttribute('inert', '')
        Object.assign(clone.style, {
          position: 'absolute',
          left: `${editorRect.left - cardRect.left}px`,
          top: `${editorRect.top - cardRect.top}px`,
          width: `${editorRect.width}px`,
          margin: '0',
          pointerEvents: 'none',
          boxSizing: editorStyle.boxSizing,
          padding: editorStyle.padding,
          fontFamily: editorStyle.fontFamily,
          fontSize: editorStyle.fontSize,
          fontWeight: editorStyle.fontWeight,
          fontStyle: editorStyle.fontStyle,
          lineHeight: editorStyle.lineHeight,
          letterSpacing: editorStyle.letterSpacing,
          color: editorStyle.color,
          textAlign: editorStyle.textAlign,
          textIndent: editorStyle.textIndent,
          whiteSpace: editorStyle.whiteSpace,
          wordBreak: editorStyle.wordBreak,
          overflowWrap: editorStyle.overflowWrap,
          direction: editorStyle.direction,
          tabSize: editorStyle.tabSize,
        })
        // Match the editor's own box height; otherwise the clone's intrinsic
        // height can differ by a pixel when fonts/subpixel rounding differ.
        clone.style.minHeight = `${editorRect.height}px`
        wrapper.append(clone)
        document.body.append(wrapper)

        let live = false
        let settled = false
        /** Current wrapper offset: follows the card's top edge downward. */
        let dropCurrent = 0
        let drift = null
        let cloneAnimation = null

        /**
         * Follow the card's top edge down as the collapse gives height back.
         *
         * The wrapper stays at the pre-send rect; the draft inside it moves
         * down by exactly the height the card lost, so the clone stays glued
         * to the real editor while the card shrinks. One animation, no layout
         * reads in any frame.
         */
        const setDrop = (drop, immediate = false) => {
          if (!live || settled) return
          const target = Math.max(0, Number.isFinite(drop) ? drop : 0)
          if (immediate) {
            if (drift !== null) { try { drift.cancel() } catch { /* settled */ } drift = null }
            dropCurrent = target
            wrapper.style.translate = `0 ${target.toFixed(2)}px`
            return
          }
          if (Math.abs(target - dropCurrent) < 0.25) return
          if (drift !== null) { try { drift.cancel() } catch { /* settled */ } drift = null }
          const from = dropCurrent
          // Keep the static value at the previous target so cancelling a
          // replaced drift animation never snaps the wrapper back to zero.
          wrapper.style.translate = `0 ${from.toFixed(2)}px`
          dropCurrent = target
          drift = safeAnimate(wrapper,
            [{ translate: `0 ${from.toFixed(2)}px` }, { translate: `0 ${target.toFixed(2)}px` }],
            { duration: COLLAPSE_MS, easing: COLLAPSE_EASE, fill: 'forwards' },
          )
          if (drift === null) wrapper.style.translate = `0 ${target.toFixed(2)}px`
        }

        function onReclaim(event) {
          if (!live || settled) return
          const target = event.target
          if (typeof Element !== 'undefined' && !(target instanceof Element)) return
          if (target === null || target === undefined || typeof panel.contains !== 'function' || !panel.contains(target)) return
          // Holding a modifier on its own is not the next message yet and
          // must not cancel the lift; any real key does.
          if (event.type === 'keydown' && (typeof event.key !== 'string' || GHOST_MODIFIER_KEYS.has(event.key))) return
          finalize()
        }

        function startListening() {
          for (const type of GHOST_RECLAIM_EVENTS) document.addEventListener(type, onReclaim, true)
        }

        function stopListening() {
          for (const type of GHOST_RECLAIM_EVENTS) document.removeEventListener(type, onReclaim, true)
        }

        /** One exit door for the ghost; it never touches the pin or bridge. */
        const finalize = () => {
          if (settled) return
          settled = true
          live = false
          stopListening()
          if (cloneAnimation !== null) {
            try { cloneAnimation.cancel() } catch { /* settled */ }
            cloneAnimation = null
          }
          if (drift !== null) { try { drift.cancel() } catch { /* settled */ } drift = null }
          wrapper.remove()
          panel.removeAttribute('data-dsm-send-ghost')
          if (sendCleanup === finalize) sendCleanup = null
          if (collapseDropSetter === setDrop) collapseDropSetter = null
        }

        function play() {
          const playDone = PERF.mark('enter:play')
          try {
            if (settled) return null
            const distance = Math.max(0, editorRect.bottom - cardRect.top + 12)
            wrapper.style.visibility = ''
            panel.setAttribute('data-dsm-send-ghost', '')
            live = true
            startListening()
            sendCleanup = finalize
            try {
              cloneAnimation = clone.animate(
                [{ translate: '0 0' }, { translate: `0 -${distance}px` }],
                { duration: GHOST_LIFT_MS, easing: GHOST_EASE, fill: 'forwards' },
              )
            } catch {
              // WAAPI refused the animation: drop the ghost and its marker
              // immediately rather than hiding the real draft without a copy.
              finalize()
              return null
            }
            cloneAnimation.onfinish = () => finalize()
            cloneAnimation.oncancel = () => finalize()
            return setDrop
          } finally { playDone() }
        }

        return { play, dispose: finalize }
      }

      function fadeText(event) {
        // A second gesture while a send already owns the composer (focused
        // Send + Enter, double click, held repeat) must not start a second
        // ghost, pin or reservation. One accepted send has one timeline.
        // A second gesture in the same task (before confirm consumed the
        // reservation) would otherwise allocate two ghosts for one send.
        // Later sends are gated by the empty-draft check, and focused non-editor
        // controls no longer enter this path at all.
        // One send timeline at a time. `pendingBridge` covers the microtask
        // before confirmation; `sendCleanup` is the live ghost, so a second
        // gesture (held Enter, focused Send, double click) can never replace
        // the first ghost's cleanup slot or start a second overlay.
        if (pendingBridge !== null || sendCleanup !== null) return
        const panel = card()
        if (panel === null) return
        const editor = panel.querySelector('[contenteditable="true"]')
        if (editor === null) return
        const text = PERF.time('enter:text', () => (editor.textContent ?? '').trim())
        const hasText = text !== ''
        if (!hasText && !hasComposerAttachment(panel)) return
        // A long transcript + a multi-line draft is the one case where
        // animating the composer's own height fights the transcript: the
        // composer gives back 40–80px while the new user row adds its height.
        // Let the host collapse it in the same commit and pre-compensate the
        // net scrollHeight change once; one-line sends keep the existing path.
        const quickCollapse = hasText && (editor.innerText || '').includes('\n')
          && (document.documentElement.dataset.dsmLazyLive === 'on'
            || (boundFlowEl !== null && boundFlowEl.childElementCount >= 48))
        // A message sent while a turn is already live is queued/steered by the
        // host, not echoed into the transcript. Running the send bridge there
        // pinned the composer against the host's own collapse and left the
        // viewport 112px below/above the wrong floor. Leave queue/steer to the
        // host; the normal one-turn timeline starts only when idle.
        if (document.querySelector('[data-chat-running]') !== null
          || document.querySelector('[data-holding]') !== null
          || [...document.querySelectorAll('[data-composer-card] button[aria-label]')]
            .some(button => isStopLabel(button.getAttribute('aria-label') ?? ''))) return
        // With motion/chat/reduced off and a non-keep send policy, the host
        // owns the instant collapse/follow. Running the bridge here only
        // inflated the floor with a spacer and then removed it a frame later.
        // `keep` is a position policy and still gets the geometry hold below.
        if (off() && sendScrollMode() !== 'keep') return
        // A new send owns its rows as live content even if a session switch
        // happened moments earlier (for example opening a new chat then sending
        // immediately). Do not let the switch-history guard swallow them.
        switchAt = 0
        sendSignal.note()
        // Layout compensation runs regardless of the motion switches: it is
        // geometry, not an animation. Without it the collapse drags the
        // transcript down even when every animation is turned off.
        // Stop any in-flight growth/collapse first so prepareBridge records the
        // real current pre-send height, not a stale animation target.
        PERF.time('enter:cancel-height', () => cancelCardHeight())
        if (!quickCollapse) PERF.time('enter:prepare-bridge', () => prepareBridge())
        if (off()) {
          // Keep is a position policy, not motion: install its scrollTop claim
          // even while every animation is disabled. beginSendView reduces
          // smooth to the host's instant jump and leaves instant alone.
          // Hold the pre-send port height across the host commit, then put the
          // compensating spacer in BEFORE releasing it. Animating from an RO
          // that fires after the host has already collapsed let the viewport
          // jump down and up under reduced motion.
          pinComposerForSend(panel)
          beginSendView()
          // Keep the reservation: the collapse still clamps the viewport even
          // with every animation off. It settles when the row lands (or on the
          // timeout) and only the upward glide is skipped.
          //
          // It has to be started here, because this return skips `confirm()`
          // — and the prep would then stay latched for the rest of the session,
          // which `turnActive()` reads as "a send is in flight".
          const settle = () => {
            try {
              if (event !== undefined && event.defaultPrevented) {
                pendingBridge = null
                releaseComposerPin()
                endSendView(true)
                return
              }
              beginBridge()
              startOffCollapseWhenClear(panel)
            } catch {
              pendingBridge = null
              releaseComposerPin()
            }
          }
          if (event === undefined) settle()
          else if (typeof queueMicrotask === 'function') queueMicrotask(settle)
          else Promise.resolve().then(settle)
          return
        }
        if (!hasText) {
          // Attachment-only send: no text ghost, but the viewport claim and
          // bridge still belong to the gesture.
          const confirmOnly = () => {
            if (event !== undefined && event.defaultPrevented) {
              pendingBridge = null
              endSendView(true)
              return
            }
            // Only an accepted send opens the live turn window. Marking it at
            // gesture time kept a host-blocked Enter "live" for the 4s tail.
            markLive()
            if (DIAG.enabled) diagStartSend()
            beginSendView()
            beginBridge()
          }
          if (event === undefined) confirmOnly()
          else if (typeof queueMicrotask === 'function') queueMicrotask(confirmOnly)
          else Promise.resolve().then(confirmOnly)
          return
        }
        // Seed the transparent lazy layer BEFORE building the ghost overlay,
        // while the keydown task's layout is still clean. Doing this inside
        // the confirm microtask after the overlay was appended forced a
        // layout with the new fixed clone and cost ~19ms on a 500-row page.
        // `markLive()` sees the attribute already on, so it never re-seeds.
        syncLiveLazy(true)
        if (quickCollapse) {
          sendLazyBaseline = scrollEl !== null ? scrollEl.scrollHeight : 0
          document.documentElement.dataset.dsmSendQuick = 'on'
          window.setTimeout(() => {
            if (document.documentElement.dataset.dsmSendQuick === 'on') delete document.documentElement.dataset.dsmSendQuick
          }, 1800)
        }
        PERF.read('enter:rect')
        const cardRect = PERF.time('enter:card-rect', () => panel.getBoundingClientRect())
        // Measure the draft box in the same clean layout as the card. Reading
        // it later, after the ghost was appended to the body, forced a full
        // transcript layout and cost ~34ms.
        const editorRectAtSend = PERF.time('enter:editor-rect', () => editor.getBoundingClientRect())
        const editorStyleAtSend = getComputedStyle(editor)
        // Hold the pre-send height across the host commit, so the collapse has
        // something real to animate from instead of popping back up.
        if (!quickCollapse) PERF.time('enter:pin-composer', () => pinComposerForSend(panel))
        if (cardRect.width < 4 || cardRect.height < 4) {
          finishBridge(false)
          return
        }
        const ghost = createSendGhost(panel, cardRect, editorRectAtSend, editorStyleAtSend)

        const abort = () => {
          ghost.dispose()
          syncLiveLazy(false)
          sendLazyBaseline = 0
          delete document.documentElement.dataset.dsmSendQuick
          pendingBridge = null
          finishBridge(false)
          releaseComposerPin()
        }

        const confirm = () => {
          if (event !== undefined && event.defaultPrevented) {
            abort()
            return
          }
          // Arm the live window only once the host has accepted the gesture;
          // this still runs in the confirmation microtask, before the commit.
          markLive()
          // The spacer goes in here: after the host commit, before paint, so
          // the collapse cannot clamp the viewport and a blocked send never
          // inserts anything.
          // The viewport claim goes first: it has to shadow the property the
          // host is about to assign, and that commit can land in the same
          // microtask checkpoint as this one.
          if (DIAG.enabled) diagStartSend()
          beginSendView()
          if (!quickCollapse) beginBridge()
          // The composer now eases from its pinned pre-send height down to the
          // natural one — one animation, one owner, no re-expand — but only
          // once the commit that produced it has been laid out.
          collapseDropSetter = ghost.play()
          if (!quickCollapse) scheduleCollapse(panel)
        }
        if (event === undefined) {
          confirm()
          return
        }
        if (typeof queueMicrotask === 'function') queueMicrotask(confirm)
        else Promise.resolve().then(confirm)
      }

      let heightAnim = null
      let heightAnimTarget = null
      let heightAnimTo = 0
      let heightShrinkWatch = null
      /** Draft scrollbar sync throttle. */
      let draftSyncedAt = 0
      let draftSyncTimer = 0
      /** A turn-scoped sample is open until the reply goes idle. */
      let turnOpen = false
      let turnIdleTicks = 0
      let lastHeight = 0
      /** Last natural height of the draft scrollport (not the card). */
      let lastPortHeight = 0
      /** Draft scrollport pinned for the send collapse (it is the only owner). */
      let composerPin = null
      let composerPinHeight = 0
      /** Watches the editor until the host actually empties it. */
      let draftWatch = null
      let draftWatchTimer = 0
      /** Frames pending before the collapse starts (see scheduleCollapse). */
      let collapseFrame = 0
      let offCollapseTries = 0
      /** Moves the send ghost down with the card's top edge; null once it is gone. */
      let collapseDropSetter = null

      /**
       * Composer height ownership.
       *
       * Two writers, never at the same time:
       *
       *   1. A send: this controller pins the draft scrollport to its pre-send
       *      height *before* the host commits, then animates it down to the
       *      natural height. Pinning is what stops the observed flash — without
       *      it the commit already painted the collapsed card, and the
       *      ResizeObserver path then re-expanded it to its old height for the
       *      animation's first frame (the "small → tall → small" bounce).
       *   2. Typing: the card's ResizeObserver eases *growth* only. A shrink
       *      has already been painted by the host, so animating it would
       *      re-expand the card first; shrinks are therefore left alone.
       *
       * `heightAnim` is the single "someone owns the scrollport" flag: the
       * observer skips while it is set, so the two paths cannot interleave.
       */
      function cancelCardHeight() {
        if (collapseFrame !== 0) { cancelAnimationFrame(collapseFrame); collapseFrame = 0 }
        releaseComposerPin()
        stopHeightAnimation()
        const panel = card()
        if (panel !== null) {
          lastHeight = panel.getBoundingClientRect().height
          const port = draftScrollport(panel)
          lastPortHeight = port === panel ? 0 : port.getBoundingClientRect().height
        }
      }

      /** Retire the current composer-height WAAPI and clear only its target. */
      function stopHeightAnimation() {
        if (heightAnim === null) return
        const animation = heightAnim
        const target = heightAnimTarget
        heightAnim = null
        heightAnimTarget = null
        heightAnimTo = 0
        if (heightShrinkWatch !== null) { heightShrinkWatch.disconnect(); heightShrinkWatch = null }
        try { animation.cancel() } catch { /* already settled */ }
        if (target !== null) target.style.removeProperty('height')
      }

      /**
       * Start the collapse after the commit that produced it has been laid out.
       *
       * The frame that commits a send is the heaviest of the whole turn: a full
       * transcript relayout plus the new turn's render, measured at 70–200ms.
       * A 200ms height animation started inside that frame loses its first two
       * or three to it — which is exactly the report "the animation exists but
       * only renders two frames". The pin already holds the pre-send height, so
       * waiting two frames is invisible, and the animation then runs on a quiet
       * main thread instead of competing with the commit.
       */
      function scheduleCollapse(panel) {
        if (collapseFrame !== 0) cancelAnimationFrame(collapseFrame)
        collapseFrame = requestAnimationFrame(() => {
          collapseFrame = requestAnimationFrame(() => {
            collapseFrame = 0
            collapseComposer(panel)
          })
        })
      }

      /**
       * Geometry-only collapse for motion off / reduced motion. The port is
       * pinned at its pre-send height across the host commit; on the quiet
       * frame after it we grow the spacer to the exact drop and release the
       * pin in one task. No WAAPI, no animated height, no viewport clamp.
       */
      function collapseComposerInstantly() {
        if (composerPin === null) return
        const port = composerPin
        const from = composerPinHeight
        port.style.removeProperty('height')
        const natural = port.getBoundingClientRect().height
        // Same clean layout: the card without the pin also includes every
        // non-draft row the commit removed (attachment strip, notice, ...).
        const naturalCard = panel.getBoundingClientRect().height
        if (!(natural > 1 && from > natural + 1)) {
          // The host has cleared the editor but not yet committed the collapsed
          // layout. Put the pin back (no frame paints unpinned) and retry next
          // frame; only release once the natural height actually dropped.
          port.style.height = `${from.toFixed(2)}px`
          if (++offCollapseTries <= 120) {
            collapseFrame = requestAnimationFrame(() => {
              collapseFrame = 0
              collapseComposerInstantly()
            })
          } else {
            releaseComposerPin()
          }
          return
        }
        PERF.trace('composer.collapse.instant', `from=${from.toFixed(0)} natural=${natural.toFixed(0)} bridge=${bridge !== null ? 1 : 0}`)
        if (bridge !== null) {
          const portDrop = from - natural
          const drop = bridge.base > 0 && naturalCard > 1
            ? Math.max(portDrop, bridge.base - naturalCard)
            : portDrop
          bridge.drop = drop
          bridge.animated = false
          if (bridge.spacer.isConnected) bridge.spacer.style.height = `${drop.toFixed(2)}px`
        }
        releaseComposerPin()
      }

      function startOffCollapseWhenClear(panel) {
        offCollapseTries = 0
        const editor = panel.querySelector('[contenteditable="true"]')
        if (editor === null || (editor.textContent ?? '').trim() === '') {
          scheduleCollapse(panel)
        } else {
          watchDraftEmpty(panel)
        }
      }

      function releaseComposerPin() {
        stopDraftWatch()
        if (composerPin === null) return
        const port = composerPin
        port.style.removeProperty('height')
        composerPin = null
        composerPinHeight = 0
        const panel = card()
        if (panel !== null) {
          lastHeight = panel.getBoundingClientRect().height
          const naturalPort = draftScrollport(panel)
          lastPortHeight = naturalPort === panel ? 0 : naturalPort.getBoundingClientRect().height
          syncDraftScrollNow()
        }
      }

      /** Phase 1 of a send: hold the pre-commit height across the commit. */
      function pinComposerForSend(panel) {
        cancelCardHeight()
        const port = draftScrollport(panel)
        if (port === null || port === panel || !port.isConnected) return
        const height = port.getBoundingClientRect().height
        if (!(height > 1)) return
        PERF.trace('composer.pin', `${height.toFixed(1)}px`)
        port.style.height = `${height.toFixed(2)}px`
        composerPin = port
        composerPinHeight = height
      }

      /** Phase 2 of a send: ease from the pinned height to the natural one. */
      /**
       * Phase 2 of a send.
       *
       * The host does not always clear the draft in the same task as the
       * gesture: it may commit the message first and empty the editor a tick or
       * two later. Measuring straight away then finds the full height still in
       * place, so there is nothing to animate and the card snaps. Instead the
       * pin is held and the editor is watched until it is actually empty; only
       * then does the single collapse animation start. A timeout releases the
       * pin so a blocked send can never strand it.
       */
      function collapseComposer(panel) {
        if (composerPin === null) return
        if (off()) {
          // Motion was disabled at gesture time (or while the draft was
          // clearing): run the geometry-only collapse once the host committed
          // the empty editor. Measuring before that commit saw the old port
          // height, released the pin too early, and let the viewport jump.
          collapseComposerInstantly()
          return
        }
        const port = composerPin
        const from = composerPinHeight
        // Measure the natural height with the pin lifted, restore it in the same
        // task (no frame is painted unclipped).
        port.style.removeProperty('height')
        const natural = port.getBoundingClientRect().height
        // Same clean layout: total card height without the pin. The spacer and
        // the ghost track the card's top edge, so they must reserve the whole
        // card drop, not only the draft-port slice (an attachment strip adds
        // height without resizing the port).
        const naturalCard = panel.getBoundingClientRect().height
        if (natural > 1 && from > natural + 1) {
          port.style.height = `${from.toFixed(2)}px`
          const portDrop = from - natural
          const drop = bridge !== null && bridge.base > 0 && naturalCard > 1
            ? Math.max(portDrop, bridge.base - naturalCard)
            : portDrop
          PERF.trace('composer.collapse', `from=${from.toFixed(1)} natural=${natural.toFixed(1)}`)
          const animation = safeAnimate(port,
            [{ height: `${from.toFixed(2)}px` }, { height: `${natural.toFixed(2)}px` }],
            { duration: COLLAPSE_MS, easing: COLLAPSE_EASE, fill: 'forwards' },
          )
          if (animation === null) {
            PERF.trace('composer.collapse.skip', 'animation refused')
            releaseComposerPin()
            return
          }
          heightAnim = animation
          heightAnimTarget = port
          // Companions start only once the card itself is animating, so a
          // refused animation cannot move the reservation or the ghost alone.
          // The spacer grows on the same clock, so the scroll content height
          // never changes while the card shrinks; driving it from here instead
          // of writing it from the card's ResizeObserver removes one layout
          // write and one forced read from every frame of the animation.
          animateBridgeSpacer(drop)
          if (collapseDropSetter !== null) collapseDropSetter(drop)
          let settled = false
          const finish = () => {
            if (settled) return
            settled = true
            if (heightAnim !== animation) return
            heightAnim = null
            heightAnimTarget = null
            releaseComposerPin()
            lastHeight = panel.getBoundingClientRect().height
            try { animation.cancel() } catch { /* already settled */ }
          }
          animation.onfinish = finish
          animation.oncancel = finish
          return
        }
        // Still full: hold the pin and wait for the host to empty the editor.
        port.style.height = `${from.toFixed(2)}px`
        PERF.trace('composer.collapse.defer', `from=${from.toFixed(1)} natural=${natural.toFixed(1)}`)
        const editor = panel.querySelector('[contenteditable="true"]')
        if (editor !== null && (editor.textContent ?? '').trim() === '') {
          // The draft is already gone and the card did not shrink: there is
          // nothing to animate. Holding the pin would only delay the bridge's
          // payout for the full watch timeout.
          PERF.trace('composer.collapse.noop', `from=${from.toFixed(1)}`)
          releaseComposerPin()
          return
        }
        watchDraftEmpty(panel)
      }

      function watchDraftEmpty(panel) {
        stopDraftWatch()
        if (typeof MutationObserver !== 'function') {
          releaseComposerPin()
          return
        }
        draftWatch = new MutationObserver(() => {
          if (composerPin === null) { stopDraftWatch(); return }
          const editor = panel.querySelector('[contenteditable="true"]')
          if (editor !== null && (editor.textContent ?? '').trim() !== '') return
          PERF.trace('composer.draft-empty', '')
          stopDraftWatch()
          // Same reason as the first attempt: the commit that cleared the draft
          // is the acceptance frame — the echo row, and on the first send of a
          // blank session the whole views subtree — so the collapse waits for
          // that frame to be laid out instead of competing with it.
          scheduleCollapse(panel)
        })
        draftWatch.observe(panel, { childList: true, subtree: true, characterData: true })
        draftWatchTimer = window.setTimeout(() => {
          PERF.trace('composer.watch-timeout', '')
          stopDraftWatch()
          releaseComposerPin()
        }, 800)
      }

      function stopDraftWatch() {
        if (draftWatch !== null) { draftWatch.disconnect(); draftWatch = null }
        if (draftWatchTimer !== 0) { clearTimeout(draftWatchTimer); draftWatchTimer = 0 }
      }

      /**
       * Ease the composer card to its new height.
       *
       * @param {number} [height] - the height from the ResizeObserver record.
       *   Passing it keeps this off the layout path: a `getBoundingClientRect`
       *   here forces a full layout of the card on every keystroke that wraps a
       *   line, inside a callback that already ran after layout.
       */
      /**
       * Animate the draft scrollport from its previous natural height to the
       * new one. Only the draft's own growth uses this path; attachments,
       * notices and toolbar wrapping grow the card without resizing the draft.
       */
      function startPortAnimation(port, from, to) {
        stopHeightAnimation()
        if (port === null || port === undefined || !port.isConnected || !(to - from > 0.5)) return false
        const animation = safeAnimate(port,
          [{ height: `${Math.max(0, from).toFixed(2)}px` }, { height: `${to.toFixed(2)}px` }],
          { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
        )
        if (animation === null) return false
        heightAnim = animation
        heightAnimTarget = port
        heightAnimTo = to
        if (typeof MutationObserver === 'function') {
          heightShrinkWatch = new MutationObserver(() => {
            if (heightAnim !== animation) return
            // Measure the inner grow/content box, not port.scrollHeight: the
            // active WAAPI height keeps the port's scrollHeight at its old
            // target while text has already shrunk (or grown), so a check on
            // the outer port never noticed Ctrl+A/Backspace until the 200ms
            // animation ended and the card snapped. The inner block has the
            // real natural content height (52px empty/two lines, 76px three).
            const contentRoot = port.firstElementChild
            const contentHeight = contentRoot !== null
              ? contentRoot.getBoundingClientRect().height
              : port.scrollHeight
            const targetHeight = heightAnimTo
            if (Math.abs(contentHeight - targetHeight) < 0.5) return
            const panel = card()
            const livePort = port.getBoundingClientRect().height
            stopHeightAnimation()
            if (contentHeight < targetHeight - 0.5) {
              // Draft shrank/deleted: release to the host's natural layout.
              lastPortHeight = port.getBoundingClientRect().height
              if (panel !== null) lastHeight = panel.getBoundingClientRect().height
              syncDraftScrollNow()
              return
            }
            // More lines landed while the old target was animating: retarget
            // from the live height to the new natural content height.
            lastHeight += contentHeight - targetHeight
            lastPortHeight = contentHeight
            if (startPortAnimation(port, livePort, contentHeight)) return
            lastPortHeight = port.getBoundingClientRect().height
            if (panel !== null) lastHeight = panel.getBoundingClientRect().height
            syncDraftScrollNow()
          })
          heightShrinkWatch.observe(port, { childList: true, subtree: true, characterData: true })
        }
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          if (heightAnim !== animation) return
          heightAnim = null
          heightAnimTarget = null
          heightAnimTo = 0
          if (heightShrinkWatch !== null) { heightShrinkWatch.disconnect(); heightShrinkWatch = null }
          port.style.removeProperty('height')
          lastPortHeight = to
          const panel = card()
          if (panel !== null) lastHeight = panel.getBoundingClientRect().height
          syncDraftScrollNow()
          try { animation.cancel() } catch { /* settled */ }
        }
        animation.onfinish = finish
        animation.oncancel = () => {
          if (heightAnim !== animation) return
          heightAnim = null
          heightAnimTarget = null
          heightAnimTo = 0
          if (heightShrinkWatch !== null) { heightShrinkWatch.disconnect(); heightShrinkWatch = null }
          port.style.removeProperty('height')
        }
        return true
      }

      /**
       * Ease card growth caused by the draft itself. The previous version
       * assumed every card growth came from the draft, animated the port to
       * `natural - delta` even for attachments, ignored shrinks while a growth
       * animation was running, and never resynced the draft scrollbar at the
       * end. This tracks the port's own natural height, cancels/retargets from
       * live geometry on interruption, and always leaves the marker in sync.
       */
      function easeCardHeight(height) {
        PERF.frame('card:ease')
        const easeDone = PERF.mark('card:ease')
        try {
        const panel = card()
        if (panel === null) return
        // A send owns the scrollport until its collapse settles.
        if (composerPin !== null) { PERF.trace('composer.ease.skip', 'pin'); return }
        const to = typeof height === 'number' && height > 0 ? height : panel.getBoundingClientRect().height
        const port = draftScrollport(panel)
        const hasPort = port !== null && port !== panel
        const naturalPort = hasPort ? port.getBoundingClientRect().height : 0
        const from = lastHeight
        const previousPort = lastPortHeight
        const active = heightAnim !== null
        if (off()) {
          if (active) stopHeightAnimation()
          lastHeight = to
          lastPortHeight = naturalPort
          syncDraftScrollNow()
          return
        }
        if (active) {
          // The port animation itself resizes the card every frame, so the
          // card ResizeObserver fires with intermediate heights while the
          // natural port target has not changed. `getBoundingClientRect()` on
          // the port returns the animated intermediate height, so use the
          // stored animation target plus scrollHeight to tell a self-induced
          // delivery from real content growth/shrink. Earlier versions either
          // cancelled on the first delivery or restarted every frame.
          const activeTarget = heightAnimTarget
          const livePort = activeTarget !== null && activeTarget.isConnected
            ? activeTarget.getBoundingClientRect().height
            : 0
          const contentHeight = activeTarget !== null && activeTarget.isConnected
            ? activeTarget.scrollHeight
            : 0
          if (to <= from + 0.5 && contentHeight >= heightAnimTo - 0.5) return
          stopHeightAnimation()
          const naturalNow = activeTarget !== null && activeTarget.isConnected
            ? activeTarget.getBoundingClientRect().height
            : naturalPort
          if (off()) {
            lastHeight = to
            lastPortHeight = naturalNow
            syncDraftScrollNow()
            return
          }
          if (to < from - 1 || naturalNow < heightAnimTo - 0.5) {
            // Draft content actually shrank (or the draft target moved down):
            // drop to the natural layout the host already painted.
            lastHeight = to
            lastPortHeight = naturalNow
            syncDraftScrollNow()
            return
          }
          lastHeight = to
          lastPortHeight = naturalNow
          // More lines arrived (or other card content grew): retarget from live
          // geometry to the new natural port height.
          if (activeTarget !== null && naturalNow > livePort + 0.5) {
            PERF.trace('composer.ease.retarget', `${livePort.toFixed(0)}->${naturalNow.toFixed(0)}`)
            if (!startPortAnimation(activeTarget, livePort, naturalNow)) syncDraftScrollNow()
            return
          }
          syncDraftScrollNow()
          return
        }
        lastHeight = to
        if (Math.abs(to - from) < 2) {
          lastPortHeight = naturalPort
          return
        }
        // Shrinks are already painted by the host; animating them would first
        // re-expand the port, then collapse it (the three-flash effect).
        if (to < from - 1) {
          lastPortHeight = naturalPort
          syncDraftScrollNow()
          return
        }
        // The initial bind can happen before the editable/scrollport exists
        // (hero/empty composer), leaving the last port height at 0. Without a
        // known draft baseline, do not guess from the card delta: an attachment
        // growing the card would otherwise squash the draft port to 0px. Input
        // sync establishes the baseline; the next growth then animates.
        if (!hasPort || previousPort <= 0 || naturalPort <= previousPort + 0.5) {
          // The card grew, but not because the draft area grew (attachments,
          // notices, toolbar wrapping). Leave the draft port alone.
          lastPortHeight = naturalPort
          syncDraftScrollNow()
          return
        }
        lastPortHeight = naturalPort
        PERF.trace('composer.ease', from.toFixed(0) + '->' + to.toFixed(0) + ' port=' + previousPort.toFixed(0) + '->' + naturalPort.toFixed(0))
        if (!startPortAnimation(port, previousPort, naturalPort)) syncDraftScrollNow()
        } finally { easeDone() }
      }

      function hasOpenChoicePopup() {
        for (const element of document.querySelectorAll('[role="menu"], [role="listbox"], [data-menu-popup]')) {
          if (element.hasAttribute('data-dsm-ghost') || element.hasAttribute('inert')) continue
          if (element.getClientRects().length > 0) return true
        }
        return false
      }

      function onInput(event) {
        if (event.type !== 'keydown') return
        const target = event.target
        if (!(target instanceof Element)) return
        const panel = card()
        if (event.key === 'Enter') {
          if (DIAG.enabled) diagPush('enter', {
            p: panel === null ? 0 : 1,
            c: panel !== null && panel.contains(target) ? 1 : 0,
            s: event.shiftKey ? 1 : 0,
            tg: target.tagName + (target.isContentEditable ? '*' : ''),
            tx: panel === null ? -1 : (panel.querySelector('[contenteditable="true"]')?.textContent ?? '').length,
          })
        }
        if (panel === null || !panel.contains(target)) return
        if (event.key !== 'Enter') {
          syncDraftScroll()
          return
        }
        // A candidate-confirming Enter is the IME's, not a send gesture. Do
        // not arm the send timeline, hide the editor or play the upward ghost.
        if (ime.isIme(event)) return
        // Only the editor's own Enter is a send gesture. Enter on a focused
        // model trigger, send/stop button, attachment control or toolbar
        // button belongs to that control (and a native button emits its click).
        const editor = target.closest('[contenteditable="true"]')
        if (editor === null || !panel.contains(editor)) return
        bindCard()
        // Shift+Enter is a newline; Alt+Enter is not a host send gesture.
        // Ctrl/Cmd+Enter IS the host's accelerated send and must run the same
        // timeline as plain Enter (previously it collapsed with no bridge).
        if (event.shiftKey || event.altKey || event.repeat) return
        if (hasOpenChoicePopup()) return
        // Sampling window: the whole turn, from this gesture until the reply ends.
        PERF.openTurn()
        turnOpen = true
        turnIdleTicks = 0
        const done = PERF.mark('enter:keydown')
        try { fadeText(event) } finally { done() }
      }

      /** Paste, drag-drop and IME edits reach the draft without a keydown. */
      function onDraftInput(event) {
        const target = event.target
        if (!(target instanceof Element)) return
        const panel = card()
        if (panel === null || !panel.contains(target)) return
        syncDraftScroll()
      }

      function onClick(event) {
        const target = event.target
        if (!(target instanceof Element)) return
        const button = target.closest('[data-composer-card] button[aria-label]')
        if (button === null) return
        const label = button.getAttribute('aria-label') ?? ''
        if (isStopLabel(label)) return
        if (!isSendLabel(label)) return
        if (hasOpenChoicePopup()) return
        // The card may have been remounted (session switch, approval swap)
        // since the last keystroke; rebind before the gesture uses it.
        bindCard()
        PERF.openTurn()
        turnOpen = true
        turnIdleTicks = 0
        const done = PERF.mark('enter:click')
        try { fadeText(event) } finally { done() }
      }

      let scrollEl = null
      let atBottom = true
      /** When the reader last touched the scroller with a real gesture. */
      let gestureAt = 0
      /** When `atBottom` was last recomputed from layout. */
      let atBottomAt = 0
      /** How long a gesture keeps the floor comparison live. */
      const GESTURE_MS = 350
      /** Longest the cached floor answer may go unsampled. */
      const SAMPLE_MS = 250

      /* ------------------------------------------------------------------ *
       * Live follow glide.
       *
       * The host's ScrollFollow assigns scrollTop directly on every content
       * resize, and within 25px of the floor it jumps instead of smoothing.
       * That is why the viewport stops moving smoothly once it catches up with
       * the output.
       *
       * Taking the scroll position over breaks the host's follow state (its
       * sampler sees a viewport that lags and turns following off), and lying
       * to it would break the virtualizer. So this controller leaves the real
       * scroll position alone and eases the FLOW's own translate instead: the
       * host thinks it is already at the tail, the virtualizer renders the
       * right window, and the reader sees the content glide into place.
       *
       * Only downward host follow steps are glided; user gestures, our own
       * send bridge, jump-to-turn and back-to-bottom reset it. The inline
       * translate is removed when the turn ends.
       * ------------------------------------------------------------------ */
      const GLIDE_TAU = 90
      /**
       * Critically damped second-order follower, solved in closed form.
       *
       * First-order exponential decay (`offset *= exp(-dt/tau)`) starts at
       * its fastest visual speed on the event frame and then only brakes.
       * Real content easing in has a soft start, a brief fast middle and a
       * long quiet landing. A critically damped spring with omega = 2/tau
       * has exactly the same area (same mean lag as the old follower) but
       * zero initial velocity and no overshoot. Between host scroll steps we
       * integrate analytically from the current offset AND velocity, so a
       * new step stacks with continuous motion instead of resetting it.
       * No extra frame loop, no layout reads and no audio/physics library.
       */
      const GLIDE_OMEGA = 2000 / GLIDE_TAU
      /**
       * Evaluate a CSS cubic-bezier numerically. Keeping the easing to a
       * standard cubic-bezier (instead of WAAPI's linear() function) is what
       * lets Chromium hand the whole transform track to the compositor. A
       * main-thread animation loses its start during a 60–120ms React commit
       * and catches up in one step when the thread returns — the visible
       * "jump" this follower exists to remove.
       */
      function cubicBezierEase(x1, y1, x2, y2) {
        const cx = 3 * x1
        const bx = 3 * (x2 - x1) - cx
        const ax = 1 - cx - bx
        const cy = 3 * y1
        const by = 3 * (y2 - y1) - cy
        const ay = 1 - cy - by
        return t => {
          if (t <= 0) return 0
          if (t >= 1) return 1
          let s = t
          for (let i = 0; i < 8; i += 1) {
            const x = ((ax * s + bx) * s + cx) * s
            const dx = (3 * ax * s + 2 * bx) * s + cx
            if (Math.abs(x - t) < 1e-5) break
            const next = s - (x - t) / (dx !== 0 ? dx : 1e-6)
            if (!Number.isFinite(next)) break
            s = Math.min(1, Math.max(0, next))
          }
          return ((ay * s + by) * s + cy) * s
        }
      }
      const GLIDE_EASE = 'cubic-bezier(0.22, 0.61, 0.36, 1)'
      const GLIDE_EASE_FN = cubicBezierEase(0.22, 0.61, 0.36, 1)
      const ENTRANCE_EASE = 'cubic-bezier(0.37, 0, 0.63, 1)'
      const ENTRANCE_EASE_FN = cubicBezierEase(0.37, 0, 0.63, 1)
      const GLIDE_TRACK_MS = 380
      /**
       * How long after a growth write a scroll delta still counts as ours.
       *
       * The stage writes every ~32ms, so this swallows the host's follow of our
       * own animation and nothing else: a real jump (a reflow the stage did not
       * animate) still arrives later than this and is glided.
       */
      const GLIDE_OURS_MS = 120
      let glideFlow = null
      let glideBox = null
      let glideMode = 'style'
      let glideScroller = null
      let glideOffset = 0
      /** d(offset)/dt in px/s; negative while the lag is being recovered. */
      let glideVelocity = 0
      /** Last whole-pixel offset actually written to the DOM. */
      let glidePx = 0
      /** Whether the flow box carries a temporary compositor hint. */
      let glideWill = false
      let glideFrame = 0
      let glideLast = 0
      let glideTop = 0
      let glideUserUntil = 0
      let glidePointer = false
      let glideCleanup = null
      /**
       * The live follower on the compositor.
       *
       * The host follows every committed growth with a discrete scrollTop
       * write. The old follower integrated that distance on the main thread
       * each rAF, so a long React commit (the normal case after a send on a
       * long transcript) froze the compensation at its previous offset and the
       * next main-thread frame showed a large jump. Starting a WAAPI translate
       * track here hands the same critically damped curve to the compositor:
       * it keeps advancing at the display refresh even while React holds the
       * main thread. A later scroll step reads the carried position
       * analytically and starts a new track, so its position never jumps.
       */
      let glideTrack = null
      /**
       * Reserve & Lag ledger for the held streaming row.
       *
       * Once a row has played its 0→H entrance, text growth does not need a
       * per-frame max-height/margin write (which relaid out the transcript and
       * drove the host ResizeObserver/follow every frame). The row keeps its
       * natural layout; a ResizeObserver delta is folded into this compositor
       * translate and eased out on the same calibrated growth law. It shares
       * the single flow-translate channel with the live follow.
       */
      let revealLag = 0
      let reserveWroteAt = 0
      /** @type {{ element: Element, height: number, ro: ResizeObserver, primed: boolean } | null} */
      let reserveTail = null
      /** Additive compositor animations currently carrying reserve-reveal lag. */
      const reserveAnims = new Set()
      let additiveChecked = false
      let additiveOk = false
      /** Analytic state of the single `linear()` reveal animation. */
      let reserveTrack = null
      /** Transform target for the reveal: flow box initially, active row once it covers the viewport. */
      let reserveTarget = null
      let reserveRowWill = null

      const glideLive = () => glideFlow !== null && glideFlow.isConnected
        && glideScroller !== null && glideScroller.isConnected
        && !document.hidden && !off() && !followOff() && !viewportHeld()
        && turnActive()

      /** Whether the compositor can carry the follower's translate track. */
      function canGlideOnCompositor() {
        return glideMode === 'style' && glideBox !== null && glideBox.isConnected
          && typeof glideBox.animate === 'function' && canAnimateReveal()
          && document.documentElement.dataset.dsmLazyLive === 'on'
          && reserveAnims.size === 0
      }

      /** The position the running glide track has at `now`. */
      function glideTrackLag(now = performance.now()) {
        const track = glideTrack
        if (track === null) return 0
        const elapsed = Math.min(track.duration, Math.max(0, now - track.startedAt))
        if (elapsed >= track.duration) return 0
        const progress = elapsed / track.duration
        return track.start * (1 - GLIDE_EASE_FN(progress))
      }

      function cancelGlideTrack() {
        const track = glideTrack
        if (track === null) return
        glideTrack = null
        try { track.animation.cancel() } catch { /* settled */ }
        syncLayerHint()
      }

      /** Start one compositor translate from `offset` to rest. */
      function startGlideTrack(offset) {
        if (glideBox === null || !glideBox.isConnected) return false
        const start = Math.round(offset)
        if (Math.abs(start) < 1) return false
        const duration = GLIDE_TRACK_MS
        let animation = null
        try {
          animation = glideBox.animate(
            [{ transform: `translateY(${start}px)` }, { transform: 'translateY(0px)' }],
            { duration, easing: GLIDE_EASE, fill: 'forwards' },
          )
        } catch { return false }
        glideTrack = { animation, startedAt: performance.now(), duration, start, target: glideBox }
        syncLayerHint()
        const done = () => {
          if (glideTrack === null || glideTrack.animation !== animation) return
          glideTrack = null
          syncLayerHint()
          try { animation.cancel() } catch { /* settled */ }
        }
        animation.onfinish = done
        animation.oncancel = done
        return true
      }

      /** Keep the flow box on one compositor layer while any transform is moving. */
      function syncLayerHint() {
        if (glideBox === null || glideMode !== 'style') return
        const onFlow = reserveAnims.size > 0 && (reserveTarget === null || reserveTarget === glideBox)
        const need = glideTrack !== null || glidePx !== 0 || onFlow
        if (need === glideWill) return
        glideWill = need
        if (need) glideBox.style.willChange = 'transform'
        else glideBox.style.removeProperty('will-change')
      }


      function cancelReserveAnimations() {
        reserveTrack = null
        if (reserveRowWill !== null) {
          try { reserveRowWill.style.removeProperty('will-change') } catch { /* gone */ }
          reserveRowWill = null
        }
        if (reserveAnims.size === 0) { syncLayerHint(); return }
        for (const animation of [...reserveAnims]) {
          try { animation.cancel() } catch { /* already settled */ }
        }
        reserveAnims.clear()
        syncLayerHint()
      }

      /** Test a tiny compositor-capable transform track once; cache the answer. */
      function canAnimateReveal() {
        if (additiveChecked) return additiveOk
        additiveChecked = true
        additiveOk = false
        if (glideMode !== 'style' || glideBox === null || typeof glideBox.animate !== 'function') return false
        try {
          const probe = glideBox.animate(
            [{ transform: 'translateY(1px)' }, { transform: 'translateY(0px)' }],
            { duration: 1, easing: 'linear', fill: 'forwards' },
          )
          additiveOk = probe.effect !== null && probe.effect !== undefined
          probe.cancel()
        } catch { additiveOk = false }
        return additiveOk
      }

      /** Analytic lag of the single reveal track at the elapsed time. */
      function reserveTrackLag(elapsed) {
        if (reserveTrack === null) return 0
        const progress = Math.min(1, Math.max(0, elapsed / reserveTrack.duration))
        const ease = reserveTrack.mode === 'entrance' ? ENTRANCE_EASE_FN : GLIDE_EASE_FN
        return Math.max(0, reserveTrack.start * (1 - ease(progress)))
      }

      /**
       * Drop a main-thread follower amount that was installed for a scroll
       * step before the reserve track saw the same growth. The reserve track
       * is about to carry that distance on `transform`; leaving the older JS
       * follower on `translate` applied both at once and shoved the bubble
       * down by its own height before both eased back.
       */
      function dropJsGlideForReserve() {
        if (glideFrame !== 0) stopGlideFrame()
        glideOffset = 0
        glideVelocity = 0
        revealLag = 0
        applyGlide()
      }

      /** Start a single compositor reveal track from the given whole-pixel lag. */
      function startRevealTrack(value) {
        const target = reserveTarget !== null && reserveTarget.isConnected ? reserveTarget : glideBox
        if (target === null || !target.isConnected || typeof target.animate !== 'function' || !(value > 0.5)) return false
        if (target === glideBox) dropJsGlideForReserve()
        const start = Math.max(1, Math.round(value))
        const duration = GLIDE_TRACK_MS
        let animation = null
        try {
          animation = target.animate(
            [{ transform: `translateY(${start}px)` }, { transform: 'translateY(0px)' }],
            { duration, easing: GLIDE_EASE, fill: 'forwards' },
          )
        } catch { return false }
        reserveAnims.add(animation)
        reserveTrack = { animation, start, duration, startedAt: performance.now(), target, mode: 'growth' }
        if (target !== glideBox) {
          reserveRowWill = target
          target.style.willChange = 'transform'
        }
        syncLayerHint()
        const done = () => {
          if (!reserveAnims.delete(animation)) return
          if (reserveTrack !== null && reserveTrack.animation === animation) reserveTrack = null
          if (reserveRowWill === target && reserveAnims.size === 0) {
            try { target.style.removeProperty('will-change') } catch { /* gone */ }
            if (reserveRowWill === target) reserveRowWill = null
          }
          syncLayerHint()
        }
        animation.onfinish = () => {
          done()
          try { animation.cancel() } catch { /* already settled */ }
        }
        animation.oncancel = done
        return true
      }

      /**
       * Carry committed text growth on the compositor as one transform track.
       *
       * The track starts at the current reveal offset plus the new delta and
       * uses a two-keyframe transform with a sampled linear() step easing
       * (4ms whole-pixel samples of the calibrated catch-up law). Previous
       * track state is computed analytically, so a chunk never reads layout
       * or computed style. Early on the target is the flow column; once the
       * active row itself covers the viewport, the same translate moves only
       * that row, keeping the compositor layer small and all other rows out
       * of its intersection/paint path. Returns false when WAAPI/linear() is
       * unavailable so the caller keeps the rAF reveal-lag fallback.
       */
      function animateReserveLag(delta) {
        if (!(delta > 0.5) || !canAnimateReveal()) return false
        const target = reserveTarget !== null && reserveTarget.isConnected ? reserveTarget : glideBox
        if (target === null || !target.isConnected) return false
        let carried = 0
        if (reserveTrack !== null) {
          carried = reserveTrackLag(performance.now() - reserveTrack.startedAt)
        }
        cancelReserveAnimations()
        return startRevealTrack(carried + delta)
      }

      /** Move an in-flight reveal from the flow column onto the covering active row. */
      function switchRevealToRow(element) {
        if (reserveTarget === element || element === null || !element.isConnected) return
        const carried = reserveTrack !== null ? reserveTrackLag(performance.now() - reserveTrack.startedAt) : 0
        cancelReserveAnimations()
        reserveTarget = element
        if (carried > 0.5) startRevealTrack(carried)
      }

      /**
       * Once the streaming row is tall enough to fill the viewport and has
       * scrolled past the previous rows, translating that row alone is
       * visually identical to translating the whole column at the tail. The
       * layer is a few thousand pixels instead of the whole 100k+px transcript
       * and offscreen rows no longer participate in its per-frame transform.
       */
      function maybeSwitchRevealToRow(element) {
        if (reserveTarget === element) return
        if (glideMode !== 'style' || glideScroller === null || !glideScroller.isConnected) return
        const view = glideScroller.getBoundingClientRect()
        if (!(view.height > 200)) return
        const rect = element.getBoundingClientRect()
        if (rect.height >= view.height * 0.85 && rect.top <= view.top - 220 && rect.bottom >= view.bottom - 4) {
          switchRevealToRow(element)
        }
      }

      function applyGlide() {
        if (glideFlow === null) return
        if (glideTrack !== null) return
        // Whole pixels only. A fractional translate puts the whole column on a
        // compositor layer at a half-pixel offset and the browser resamples the
        // text on it: that is the soft, shimmering type seen while the viewport
        // was gliding, not a font or antialiasing setting.
        const total = glideOffset + revealLag
        const px = total < 0.5 ? 0 : Math.round(total)
        if (px === 0) {
          glideOffset = 0
          glideVelocity = 0
          if (total < 0.5) revealLag = 0
          if (glidePx === 0) return
          glidePx = 0
          syncLayerHint()
          if (glideMode === 'style') {
            if (glideBox !== null) glideBox.style.removeProperty('translate')
          } else {
            glideFlow.style.setProperty('--dsm-flow-glide', '0px')
          }
          return
        }
        // The analytic follower changes smoothly at high refresh rates, so
        // consecutive frames can round to the same whole pixel. Do not
        // invalidate style for a value the compositor already has.
        if (px === glidePx) return
        glidePx = px
        if (glideMode === 'style') {
          if (glideBox !== null) {
            syncLayerHint()
            glideBox.style.translate = `0 ${px}px`
          }
        } else {
          glideFlow.style.setProperty('--dsm-flow-glide', `${px}px`)
        }
      }

      function stopGlideFrame() {
        if (glideFrame !== 0) { cancelAnimationFrame(glideFrame); glideFrame = 0 }
        glideLast = 0
      }

      function resetGlide() {
        stopGlideFrame()
        cancelGlideTrack()
        stopReserveTail()
        cancelReserveAnimations()
        reserveTarget = null
        glideOffset = 0
        glideVelocity = 0
        revealLag = 0
        applyGlide()
      }

      function glideStep(now) {
        glideFrame = 0
        if (glideFlow === null || !glideFlow.isConnected
          || glideScroller === null || !glideScroller.isConnected || off()) {
          resetGlide()
          return
        }
        const dt = glideLast === 0 ? 16 : Math.min(64, Math.max(1, now - glideLast))
        glideLast = now
        if (glideLive() && !glidePointer && now >= glideUserUntil) {
          // x(t) = (x0 + (v0 + omega*x0)t) * exp(-omega*t)
          // v(t) = (v0 - omega*(v0 + omega*x0)t) * exp(-omega*t)
          const seconds = dt / 1000
          const x0 = glideOffset
          const v0 = glideVelocity
          const momentum = v0 + GLIDE_OMEGA * x0
          const envelope = Math.exp(-GLIDE_OMEGA * seconds)
          glideOffset = (x0 + momentum * seconds) * envelope
          glideVelocity = (v0 - GLIDE_OMEGA * momentum * seconds) * envelope
        } else {
          glideOffset = 0
          glideVelocity = 0
        }
        if (!(glideOffset >= 0.6)) { glideOffset = 0; glideVelocity = 0 }
        if (revealLag >= 0.5) {
          const minRate = 1 - Math.pow(1 - STAGE_MIN_RATE, dt / 16.6667)
          const rate = Math.min(1, Math.max(revealRate(revealLag, dt), minRate))
          revealLag *= 1 - rate
          if (revealLag < 0.6) revealLag = 0
        }
        if (!(glideOffset >= 0.6 || revealLag >= 0.6)) {
          applyGlide()
          glideLast = 0
          return
        }
        applyGlide()
        glideFrame = requestAnimationFrame(glideStep)
      }

      function onGlideScroll() {
        if (glideScroller === null) return
        // "Smooth follow while writing" was switched off: give the viewport
        // back to the host at once and drop every translate this controller
        // wrote. The watch interval re-attaches it when the switch returns.
        if (followOff()) { detachGlide(); return }
        const top = scrollTopNow(glideScroller)
        const previous = glideTop
        glideTop = top
        if (!glideLive() || glidePointer || performance.now() < glideUserUntil) {
          resetGlide()
          return
        }
        // Our own growth moves the floor and the host follows it; that follow
        // IS the animation. Masking it here pushed the content below the floor
        // and sprang it back between two growth passes — the up-down flicker
        // felt while an answer streams, and the reason the whole column sat on
        // a fractional translate. Only jumps the stage did not produce are
        // worth gliding.
        const now = performance.now()
        const delta = top - previous
        // Our own first-token placeholder is collapsing its height/margins
        // right now. Let the host follow that shrink unobstructed; folding it
        // into the live reserve track would move the reasoning row down by the
        // hint's height and pull it back. Scroll events never outlive this
        // short window.
        if (now < hintLayoutMotion.until) return
        // While a reserve track is moving the column, positive host-follow
        // steps are that same growth arriving as a scroll write. They must not
        // also enter the follower below: one distance, one compensation.
        if (reserveAnims.size > 0) {
          if (delta < -0.5 && reserveTrack !== null
            && (reserveTarget === null || reserveTarget === glideBox)) {
            const carried = reserveTrackLag(now - reserveTrack.startedAt)
            const next = carried - delta
            cancelReserveAnimations()
            reserveWroteAt = now
            if (next > 0.5) startRevealTrack(next)
          }
          return
        }
        // A huge downward move is a jump or a restore, never the tail follow.
        if (delta > 320) { resetGlide(); return }
        // Primary path: hand the follower to the compositor. It keeps the
        // same critical-damped position curve, but no longer depends on the
        // main thread getting a rAF during the host's post-send commits.
        if (canGlideOnCompositor()) {
          if (Math.abs(delta) <= 0.5) return
          const carried = glideTrackLag(now)
          const next = Math.max(-360, Math.min(360, carried + delta))
          if (glideFrame !== 0) stopGlideFrame()
          glideOffset = 0
          glideVelocity = 0
          cancelGlideTrack()
          if (Math.abs(next) >= 1) startGlideTrack(next)
          return
        }
        // A shrink (normally the composer giving its height back) happens
        // while a row entrance is still carried on the column. Cancelling that
        // track here used to snap the whole transcript up by the leftover lag
        // and then let the clamp move it down again — the "bubble jumps up,
        // then snaps down" visible a few hundred ms after a multi-line send.
        // Fold the shrink into the same carried track instead: the scroll
        // clamp moves the real layout down by -delta while the track becomes
        // carried - delta, so the painted position is continuous.
        if (delta < -0.5 && reserveTrack !== null
          && (reserveTarget === null || reserveTarget === glideBox)) {
          const carried = reserveTrackLag(now - reserveTrack.startedAt)
          const next = carried - delta
          cancelReserveAnimations()
          reserveWroteAt = now
          if (next > 0.5) startRevealTrack(next)
          return
        }
        // An upward move is a shrink: a clamp, the composer collapse, a fold
        // closing, or our own bridge re-pin. Snapping the offset to zero there
        // dropped every pixel of lag at once, so the content jumped down by the
        // accumulated distance and then had to glide back — a bounce with no
        // gesture behind it. Folding the correction into the offset keeps the
        // visual position continuous; real gestures already reset through the
        // wheel/pointer handlers below, which is where a reader's own upward
        // scroll is recognised.
        if (delta < -0.5) {
          glideOffset = Math.max(0, glideOffset + delta)
          if (glideOffset < 0.6) { resetGlide(); return }
          if (glideFrame === 0) {
            applyGlide()
            glideLast = 0
            glideFrame = requestAnimationFrame(glideStep)
          }
          return
        }
        if (delta <= 0.5) return
        // Cap the visual lag: beyond a few hundred pixels the virtualizer may
        // have unmounted the rows the old position would show.
        glideOffset = Math.min(360, glideOffset + delta)
        // One style write per frame: the first event applies immediately (so
        // the jump is masked before paint), later events only add to the
        // offset and the running frame picks them up.
        if (glideFrame === 0) {
          applyGlide()
          glideLast = 0
          glideFrame = requestAnimationFrame(glideStep)
        }
      }

      function onGlideWheel() {
        glideUserUntil = performance.now() + 500
        resetGlide()
      }

      function onGlidePointerDown() {
        glidePointer = true
        glideUserUntil = Infinity
        resetGlide()
      }

      function onGlidePointerEnd() {
        if (!glidePointer) return
        glidePointer = false
        glideUserUntil = performance.now() + 350
      }

      function attachGlide() {
        const flow = boundFlowEl
        const scroller = scrollEl
        if (followOff()) return
        if (flow === null || scroller === null || !flow.isConnected || !scroller.isConnected) return
        if (flow === glideFlow && scroller === glideScroller) return
        detachGlide()
        glideFlow = flow
        glideScroller = scroller
        glideMode = 'style'
        glideBox = flow
        try {
          if (getComputedStyle(flow).display === 'contents') {
            const parent = flow.parentElement
            if (parent !== null && parent.querySelector('[data-composer-seat]') === null) {
              glideBox = parent
            } else {
              // No box of our own and the parent also owns the composer: put
              // the offset on the rows through the CSS variable instead.
              glideMode = 'var'
              flow.setAttribute('data-dsm-flow-glide', '')
            }
          }
        } catch {
          glideMode = 'style'
          glideBox = flow
        }
        glideTop = scrollTopNow(scroller)
        glideOffset = 0
        glideVelocity = 0
        glidePx = 0
        glideUserUntil = 0
        glidePointer = false
        scroller.addEventListener('scroll', onGlideScroll, { passive: true })
        scroller.addEventListener('wheel', onGlideWheel, { passive: true })
        scroller.addEventListener('pointerdown', onGlidePointerDown, { passive: true })
        document.addEventListener('pointerup', onGlidePointerEnd, true)
        document.addEventListener('pointercancel', onGlidePointerEnd, true)
        glideCleanup = () => {
          scroller.removeEventListener('scroll', onGlideScroll)
          scroller.removeEventListener('wheel', onGlideWheel)
          scroller.removeEventListener('pointerdown', onGlidePointerDown)
          document.removeEventListener('pointerup', onGlidePointerEnd, true)
          document.removeEventListener('pointercancel', onGlidePointerEnd, true)
        }
        cancelFollowGlide = resetGlide
      }

      function detachGlide() {
        resetGlide()
        if (typeof glideCleanup === 'function') glideCleanup()
        glideCleanup = null
        if (cancelFollowGlide === resetGlide) cancelFollowGlide = () => {}
        if (glideFlow !== null) {
          glideFlow.style.removeProperty('--dsm-flow-glide')
          glideFlow.removeAttribute('data-dsm-flow-glide')
        }
        if (glideBox !== null && glideBox !== glideFlow) glideBox.style.removeProperty('translate')
        if (glideBox !== null) glideBox.style.removeProperty('will-change')
        glideWill = false
        if (glideFlow !== null) glideFlow.style.removeProperty('translate')
        glidePx = 0
        glideFlow = null
        glideBox = null
        glideMode = 'style'
        glideScroller = null
        glideTop = 0
        glideUserUntil = 0
        glidePointer = false
      }

      function ensureGlide() {
        if (!turnActive() || followOff()) { detachGlide(); return }
        if (glideFlow === null || glideScroller === null) attachGlide()
      }

      /**
       * A wheel or touch means the reader is taking over: release the send
       * bridge hold immediately and let the gesture win. With the row stage
       * there is no scroll animation left to cancel.
       */
      function releaseReveal() {
        // A wheel or touch means the reader is moving the viewport themselves:
        // the floor answer has to be fresh again from now on.
        gestureAt = performance.now()
        // A gesture also ends any send-time claim on the viewport, whatever
        // half of it was still running.
        cancelSettleGlide()
        endSendView(false)
        if (bridge !== null) finishBridge(false)
      }

      // Pointerdown on the scrollbar targets the scroller itself; PageUp etc.
      // target the document. Both are reader takeovers even though they do not
      // fire wheel/touchstart, so the next glide/settle frame must not overwrite
      // the reader's new position.
      function onScrollPointerDown(event) {
        if (scrollEl !== null && event.target === scrollEl) releaseReveal()
      }

      function onScrollKey(event) {
        if (scrollEl === null) return
        if (!['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' '].includes(event.key)) return
        const target = event.target
        if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]') !== null) return
        releaseReveal()
      }

      function detachScroller() {
        cancelSettleGlide()
        endSendView(true)
        detachGlide()
        document.removeEventListener('keydown', onScrollKey, true)
        if (scrollEl === null) return
        scrollEl.removeEventListener('scroll', trackScroll)
        scrollEl.removeEventListener('wheel', releaseReveal)
        scrollEl.removeEventListener('touchstart', releaseReveal)
        scrollEl.removeEventListener('pointerdown', onScrollPointerDown)
        scrollEl = null
      }

      /* ------------------------------------------------------------------ *
       * Send-time viewport ownership.
       *
       * The host has exactly one answer to "a message was sent": put the
       * viewport on the tail. Two paths reach it — a native smooth scroll when
       * completed turns are deferred, and a bare `scroller.scrollTop = floor`
       * otherwise — and the default profile (`collapseTiming: 'completion'`)
       * takes the second one for every send. From above the tail that is a
       * hard cut: the reader is looking at turn 12 and the app teleports them
       * to turn 20 the moment they press Enter.
       *
       * There is no hook for it, but the write itself is interceptable: the
       * host assigns the `scrollTop` PROPERTY, so an own property on the
       * scroller shadows `Element.prototype`'s accessor. The shim exists only
       * for the length of one send and is removed afterwards, so nothing else
       * in the app can ever see it, and everything this controller writes goes
       * through the prototype accessor instead.
       *
       * The two behaviours come from the settings:
       *   - `smooth` — the jump is refused and replaced with the same eased
       *     scroll the back-to-bottom button runs (420ms, cubic in-out). The
       *     host ends up believing it followed normally, so streaming keeps
       *     following the tail afterwards.
       *   - `keep` — the jump is refused and the reader stays exactly where
       *     they are. The host has to be told that, or it re-jumps on the next
       *     content resize: one invisible 1px nudge makes the app sample a
       *     scroll that is not its own, and 500ms later it publishes
       *     `followingTail: false` by itself.
       * ------------------------------------------------------------------ */
      /** A smaller move than this is the host keeping the tail in view. */
      const SEND_JUMP_MIN = 12
      /** The back-to-bottom glide: one duration, one curve, shared. */
      const SEND_GLIDE_MS = 420
      /** How long one send may own the viewport, at most. */
      const SEND_VIEW_MS = 1600
      /** When the `keep` nudge fires, and when the pixel comes back. */
      const SEND_NUDGE_MS = 130
      const SEND_RESTORE_MS = 900

      /** @type {{mode: 'smooth'|'keep', from: number, until: number, frame: number, endTimer: number, timer: number, timer2: number, nudged: boolean, glide: boolean} | null} */
      let sendView = null
      /** The element wearing the scrollTop shim, and what was under it. */
      let shimTarget = null
      let shimPrevious = null
      let shimHadOwn = false

      const rawScrollTop = (() => {
        if (typeof Element === 'undefined' || Element.prototype === undefined) return null
        const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
        if (descriptor === undefined || typeof descriptor.get !== 'function' || typeof descriptor.set !== 'function') return null
        return descriptor
      })()

      function readTop(element) {
        if (rawScrollTop === null) return element.scrollTop
        try { return rawScrollTop.get.call(element) } catch { return element.scrollTop }
      }

      function writeTop(element, value) {
        if (rawScrollTop === null) { element.scrollTop = value; return }
        try { rawScrollTop.set.call(element, value) } catch { element.scrollTop = value }
      }

      function floorOf(element) {
        return Math.max(0, element.scrollHeight - element.clientHeight)
      }

      /** The chosen behaviour, read from the root data attribute the settings set. */
      function sendScrollMode() {
        if (typeof document === 'undefined') return 'instant'
        const value = document.documentElement.dataset.dsmSendScroll
        return value === 'smooth' || value === 'keep' ? value : 'instant'
      }

      /* --- field diagnostics for one send ---------------------------------- */

      let diagTimer = 0

      /** The newest user row of the transcript, if there is one. */
      function diagRow() {
        const scope = boundFlowEl ?? document
        const rows = scope.querySelectorAll('[data-chat-flow-kind="user"]')
        return rows.length === 0 ? null : rows[rows.length - 1]
      }

      function diagSample(tag) {
        try {
          const row = diagRow()
          const item = row === null ? undefined : stage.items.get(row)
          const bubble = row === null ? null : row.querySelector('[data-message-bubble]')
          diagPush(tag, {
            mode: sendScrollMode(),
            live: turnActive() ? 1 : 0,
            n: stage.items.size,
            f: stage.frame !== 0 ? 1 : 0,
            owed: stage.owed === null ? 0 : 1,
            view: scrollEl === null ? null
              : [Math.round(readTop(scrollEl)), Math.round(floorOf(scrollEl)), scrollEl.clientHeight],
            br: bridge === null ? null
              : [bridge.landed ? 1 : 0, Math.round(bridge.drop), bridge.pinned ? 1 : 0],
            row: row === null ? null : [
              row.hasAttribute('data-dsm-staged') ? 1 : 0,
              row.style.maxHeight || '-',
              Math.round(row.getBoundingClientRect().height),
              row.scrollHeight,
              bubble === null ? -1 : Math.round(bubble.getBoundingClientRect().height),
            ],
            it: item === undefined || item === null ? null
              : [item.phase, Math.round(item.total), Math.round(item.revealed), item.entered === true ? 1 : 0],
          })
        } catch (error) {
          diagPush('sample.threw', { m: String((error && error.message) || error) })
        }
      }

      /** Sample one send for 1.4s: the whole reveal happens inside that. */
      function diagStartSend() {
        if (!DIAG.enabled || typeof window === 'undefined') return
        if (diagTimer !== 0) { clearInterval(diagTimer); diagTimer = 0 }
        const started = performance.now()
        diagSample('send.gesture')
        diagTimer = window.setInterval(() => {
          const elapsed = Math.round(performance.now() - started)
          diagSample(`send.${elapsed}`)
          if (elapsed >= 1400) { clearInterval(diagTimer); diagTimer = 0 }
        }, 100)
      }

      function installScrollShim(element) {
        if (shimTarget === element || rawScrollTop === null) return
        removeScrollShim()
        let previous = null
        let hadOwn = false
        try {
          previous = Object.getOwnPropertyDescriptor(element, 'scrollTop') ?? null
          hadOwn = previous !== null
        } catch {
          previous = null
          hadOwn = false
        }
        const fallback = previous
        try {
          Object.defineProperty(element, 'scrollTop', {
            configurable: true,
            enumerable: previous === null ? false : previous.enumerable === true,
            get() {
              if (fallback !== null && typeof fallback.get === 'function') return fallback.get.call(this)
              return rawScrollTop.get.call(this)
            },
            set(value) {
              if (interceptHostScroll(this, value)) return
              if (fallback !== null && typeof fallback.set === 'function') fallback.set.call(this, value)
              else rawScrollTop.set.call(this, value)
            },
          })
        } catch {
          return
        }
        shimTarget = element
        shimPrevious = previous
        shimHadOwn = hadOwn
      }

      function removeScrollShim() {
        if (shimTarget === null) return
        const target = shimTarget
        const previous = shimPrevious
        const hadOwn = shimHadOwn
        shimTarget = null
        shimPrevious = null
        shimHadOwn = false
        try {
          if (hadOwn && previous !== null) Object.defineProperty(target, 'scrollTop', previous)
          else delete target.scrollTop
        } catch {
          // Element detached, or the host took the property back: either way
          // the shim is no longer ours to remove.
        }
      }

      /**
       * The one decision the shim makes.
       * @param {Element} element - the scroller being written to.
       * @param {number} value - the position the host asked for.
       * @returns {boolean} true when the write must not happen.
       */
      function interceptHostScroll(element, value) {
        const view = sendView
        if (view === null || element !== scrollEl) return false
        if (typeof value !== 'number' || !Number.isFinite(value)) return false
        const now = performance.now()
        if (now > view.until) { endSendView(false); return false }
        const from = readTop(element)
        // The reader asked to go to the bottom (the back-to-bottom button): its
        // tween wins over this claim, which only exists to catch the host's own
        // send follow.
        if (viewportGlideActive && !view.glide) return false
        // Small moves are the host keeping the tail in view (one line of a
        // stream); those are exactly what a reader expects and are left alone.
        if (Math.abs(value - from) < SEND_JUMP_MIN) return false
        // Upward is never a follow: leave the reader's own scroll alone.
        if (value < from) return false
        if (view.mode === 'keep') return true
        if (view.glide) return true
        beginGlide(view, from)
        return true
      }

      /** The back-to-bottom glide, run for a send instead of a button. */
      function beginGlide(view, from) {
        view.glide = true
        view.until = performance.now() + SEND_GLIDE_MS + 400
        const started = performance.now()
        // Our own controllers stay out of the way for the length of it: the
        // flow glide and the paragraph pin would otherwise chase our writes.
        holdViewport(SEND_GLIDE_MS + 160)
        const step = now => {
          if (sendView !== view || scrollEl === null) { view.frame = 0; return }
          if (!scrollEl.isConnected) { view.frame = 0; endSendView(true); return }
          if (off()) { view.frame = 0; endSendView(true); return }
          const progress = Math.min(1, Math.max(0, (now - started) / SEND_GLIDE_MS))
          const eased = progress < 0.5
            ? 4 * progress * progress * progress
            : 1 - Math.pow(-2 * progress + 2, 3) / 2
          // The floor is re-read every frame: an answer may already be
          // streaming into the tail while this runs, and the glide lands on
          // where the floor is, not on where it was at the send.
          const floor = floorOf(scrollEl)
          if (progress >= 1) {
            view.frame = 0
            writeTop(scrollEl, floor)
            atBottom = true
            atBottomAt = performance.now()
            endSendView(true)
            return
          }
          writeTop(scrollEl, from + (floor - from) * eased)
          view.frame = requestAnimationFrame(step)
        }
        view.frame = requestAnimationFrame(step)
      }

      /**
       * Claim the viewport for one send, when the reader is above the tail.
       *
       * Runs from the microtask that confirms the send and therefore before the
       * host commits it, so the jump it is about to make is already covered.
       */
      function beginSendView() {
        endSendView(true)
        if (scrollEl === null || !scrollEl.isConnected) return
        let mode = sendScrollMode()
        // With motion off (or the system asking for reduced motion) "glide to
        // the bottom" has no animation to offer: fall back to the host's own
        // jump. "keep" is a position policy rather than motion, so it stays.
        if (mode === 'smooth' && off()) mode = 'instant'
        if (mode === 'instant') return
        const from = readTop(scrollEl)
        // At the tail there is nothing to own: the follow is doing what the
        // reader wants, and the stage already reveals the new row.
        if (floorOf(scrollEl) - from <= SEND_JUMP_MIN) return
        const now = performance.now()
        sendView = {
          mode,
          from,
          until: now + SEND_VIEW_MS,
          frame: 0,
          endTimer: 0,
          timer: 0,
          timer2: 0,
          nudged: false,
          glide: false,
        }
        installScrollShim(scrollEl)
        // The claim must never outlive the send on its own: the shim shadows
        // `scrollTop`, and a shim nobody removes turns the back-to-bottom
        // button into a no-op. The window closes on time even when the host
        // never writes at all.
        sendView.endTimer = window.setTimeout(() => {
          if (sendView !== null && sendView.mode === 'smooth' && sendView.glide) return
          if (sendView !== null) endSendView(false)
        }, SEND_VIEW_MS)
        if (mode !== 'keep') return
        const view = sendView
        view.timer = window.setTimeout(() => {
          view.timer = 0
          if (sendView !== view || scrollEl === null) return
          view.nudged = true
          // One pixel: far below anything a reader can see, far above the
          // half-pixel the app needs to call a scroll its own.
          writeTop(scrollEl, view.from + 1)
          view.timer2 = window.setTimeout(() => {
            view.timer2 = 0
            if (sendView !== view || scrollEl === null) return
            if (Math.abs(readTop(scrollEl) - (view.from + 1)) <= 2) writeTop(scrollEl, view.from)
          }, SEND_RESTORE_MS)
        }, SEND_NUDGE_MS)
      }

      /** Drop the claim, the shim and every pending step of it. */
      function endSendView(quiet) {
        const view = sendView
        if (view === null) return
        sendView = null
        if (view.endTimer !== 0) clearTimeout(view.endTimer)
        if (view.timer !== 0) clearTimeout(view.timer)
        if (view.timer2 !== 0) clearTimeout(view.timer2)
        if (view.frame !== 0) cancelAnimationFrame(view.frame)
        view.frame = 0
        removeScrollShim()
        // A `keep` that had to refuse a jump may still be one pixel off if the
        // gesture arrived inside the nudge window.
        if (view.mode === 'keep' && view.nudged && scrollEl !== null
          && Math.abs(readTop(scrollEl) - (view.from + 1)) <= 2) {
          writeTop(scrollEl, view.from)
        }
      }

      function attachScroller(element) {
        detachScroller()
        scrollEl = element
        if (element === null) return
        atBottom = scrollTopNow(element) + element.clientHeight >= element.scrollHeight - 8
        attachGlide()
        element.addEventListener('scroll', trackScroll, { passive: true })
        element.addEventListener('wheel', releaseReveal, { passive: true })
        element.addEventListener('touchstart', releaseReveal, { passive: true })
        element.addEventListener('pointerdown', onScrollPointerDown, { passive: true })
        document.addEventListener('keydown', onScrollKey, true)
      }

      function trackScroll() {
        if (scrollEl === null) return
        // The send bridge no longer pins the scroll position.
        //
        // It used to force `scrollTop` back to its pre-send value on every
        // scroll event while the reservation was up. Two things were wrong with
        // that. The spacer inside the composer seat already keeps the scroll
        // content at a constant height, so the follow has nothing to correct
        // — the pin guarded a jump that no longer exists. And a pin is a lie to
        // the host: it sees a scroll it did not make, decides the reader took
        // over, and publishes `followingTail: false` — after which nothing
        // follows the answer and the new row is left half behind the composer.
        // That is exactly the "it shows a slice of the bubble and then nothing
        // moves" report, and it only happened when the composer had more than
        // one line, because only then does the seat give any height back
        // (`drop > 0.5`).
        // Conversation surface remounted under us: rebind instead of letting
        // the stage manager go silently blind on a detached scroller.
        if (boundFlowEl !== null && !boundFlowEl.isConnected) {
          bindFlow()
          return
        }
        // A collapse owns the viewport while it runs. `atBottom` cannot change
        // under it, and recomputing it costs three layout reads on every scroll
        // event the collapse's own clamp emits — the thrash this path exists to
        // avoid.
        if (heightAnim !== null || composerPin !== null) return
        // The host follows the tail by assigning `scrollTop` on every content
        // resize, so during an answer a scroll event arrives on almost every
        // frame — and the comparison below reads `scrollHeight`, which forces a
        // layout on a frame that has just written one (the stage's clamp). Only
        // a reader gesture can change *whether* we are at the bottom; while the
        // follow owns the viewport the answer cannot change, so it is sampled
        // instead of recomputed on every event.
        const now = performance.now()
        if (now - gestureAt > GESTURE_MS && now - atBottomAt < SAMPLE_MS) return
        atBottomAt = now
        atBottom = scrollTopNow(scrollEl) + scrollEl.clientHeight >= scrollEl.scrollHeight - 8
        // Release a bridge residual only once the reader is off the floor, so
        // the shrink it causes can never clamp the viewport.
        if (releaseResidual !== null) {
          if (!releaseResidual.isConnected) {
            releaseResidual = null
          } else if (!atBottom) {
            releaseResidual.remove()
            releaseResidual = null
          }
        }
      }

      function scroller() {
        return resolveConversationScroller()
      }

      /**
       * The active transcript root. During the hero → conversation commit the
       * old hero flow and the new conversation flow can briefly both be
       * connected; querySelector returned the stale first one while React
       * inserted the rows into the later/active root.
       */
      function currentFlow() {
        const flows = typeof document.querySelectorAll === 'function'
          ? document.querySelectorAll('[data-slot="conversation.chat.flow"]')
          : []
        for (let index = flows.length - 1; index >= 0; index -= 1) {
          if (flows[index].isConnected) return flows[index]
        }
        return typeof document.querySelector === 'function'
          ? document.querySelector('[data-slot="conversation.chat.flow"]')
          : null
      }

      function bindFlow() {
        flowFrame = 0
        // Install the root observer before a flow exists. On the hero/new-chat
        // screen there is no flow node yet; creating the observer only on the
        // first successful bind happened one frame AFTER the first message
        // mounted its rows, so every entrance was missed on an idle screen.
        if (flowObserver === null) {
          flowObserver = new MutationObserver(records => {
            if (flowRecordsHandler !== null) flowRecordsHandler(records)
          })
          flowObserver.observe(document.documentElement, { childList: true, subtree: true })
        }
        flowRecordsHandler = handleFlowRecords
        const flow = currentFlow()
        if (flow === null) {
          if (boundFlowEl !== null && !boundFlowEl.isConnected) boundFlowEl = null
          return
        }
        if (flow === boundFlowEl && flowObserver !== null
          && scrollEl !== null && scrollEl.isConnected) return
        const nextScroller = scroller()
        if (nextScroller === null) {
          if (flowTries++ < 300) flowFrame = requestAnimationFrame(bindFlow)
          return
        }
        flowTries = 0
        if (flow !== boundFlowEl) syncLiveLazy(false)
        boundFlowEl = flow
        attachScroller(nextScroller)
        attachGlide()
        function handleFlowRecords(records) {
          // The observer lives on the document root, not on [data-conversation-
          // scroll] or the flow node: the host replaces both while moving
          // between the hero screen and a conversation. Attaching to those
          // nodes left the observer on a detached tree, so the first send after
          // a short idle missed every row entrance until the 1s watch tick.
          if (boundFlowEl === null || !boundFlowEl.isConnected || scrollEl === null || !scrollEl.isConnected) bindFlow()
          let activeFlow = boundFlowEl
          if (activeFlow === null || !activeFlow.isConnected) return
          const inFlow = (recordsToFilter, flow) => recordsToFilter.filter(record => {
            const target = record.target
            const host = target === null ? null : (target.nodeType === 1 ? target : target.parentElement)
            if (host !== null && (host === flow || flow.contains(host))) return true
            if (record.type === 'childList') {
              for (const node of record.addedNodes) {
                if (node.nodeType === 1 && (node === flow || node.contains?.(flow))) return true
              }
            }
            return false
          })
          const originalRecords = records
          records = inFlow(originalRecords, activeFlow)
          if (records.length === 0) {
            const latestFlow = currentFlow()
            if (latestFlow !== null && latestFlow !== activeFlow) {
              bindFlow()
              activeFlow = boundFlowEl
              if (activeFlow !== null && activeFlow.isConnected) records = inFlow(originalRecords, activeFlow)
            }
          }
          if (records.length === 0) return
          // A replaced transcript is announced before anything is measured,
          // clamped or adopted — that is what keeps the incoming transcript from
          // being treated as the live tail of the one that just went away, and
          // it costs one `isConnected` check when nothing was replaced.
          //
          // The send bridge is the exception: its row landing is geometry the
          // bridge has to learn even when the same delivery also replaces the
          // transcript. That is the first message of a new conversation — the
          // hero screen becomes a session in the very commit that adds the
          // bubble — and swallowing it left the bridge "not landed" for its
          // whole 1.2s window, which is what kept the viewport from following
          // the new row.
          const replaced = transcriptSignal.sync()
          if (bridge !== null) landBridgeIfLanded(records)
          if (off()) payUnstagedBridgeNow()
          if (replaced) return
          PERF.frame('flow:mutate')
          PERF.count('flow:mutate', records.length)
          if (!off() && document.documentElement.dataset.dsmLazyLive !== 'on'
            && boundFlowEl.childElementCount >= 48 && turnActive()) syncLiveLazy(true)
          if (stage.items.size > 0 && !off()) {
            for (const record of records) {
              const node = record.target
              const host = node === null ? null
                : (node.nodeType === 1 ? node : node.parentElement)
              const staged = host === null ? null : host.closest('[data-dsm-staged]')
              if (staged !== null) {
                stage.dirty.add(staged)
                // A row is committed empty and filled a commit later — that is
                // when the host starts applying its flow gap. Learn it here, on
                // the batch that fills the row, so the gap can be eased in with
                // the growth instead of appearing all at once at the end.
                const known = stage.items.get(staged)
                if (known !== undefined && !known.gapKnown && !isBlankRow(staged)) {
                  const gap = gapOf(staged, true)
                  known.gap = Math.max(known.gap ?? 0, gap)
                  known.gapKnown = true
                }
                // A held row stays clamped for the rest of the turn; new text
                // has to restart the growth pass, not wait for an unrelated
                // stage candidate.
                if (stage.items.has(staged)) stageEnsure()
              }
            }
          }
          const flowDone = PERF.mark('flow:mutate')
          try {
          if (off()) {
            // A reduced/off row that arrived empty may fill in a later commit;
            // pay the reservation back in that commit rather than after the
            // 40ms finish timer (or never, if it stayed empty).
            payUnstagedBridgeNow()
            return
          }
          if (boundFlowEl !== null && !boundFlowEl.isConnected) {
            bindFlow()
            return
          }
          // Rows arriving in later commits of a session switch are history
          // loading (or existing live rows that should be adopted at current
          // height), never a fresh entrance. Keep this guard for the whole
          // switch window even after the first tail row is adopted: keying it
          // on `stage.items.size === 0` let the second/third history rows
          // stage from zero 1s after the switch. A new send clears switchAt.
          // A live turn's existing tail still grows through held-row
          // characterData updates while its new rows wait out the window.
          const switchHistory = switchAt !== 0
            && performance.now() - switchAt < 3000
          for (const record of records) {
            // Only tail appends are new conversation content; paging older
            // history prepends into the flow and must never be staged.
            const tailAppend = record.nextSibling === null
            for (const node of record.addedNodes) {
              if (node.nodeType !== 1 || !(node instanceof Element)) continue
              if (node.hasAttribute('hidden')) continue
              // Mark before the first paint after insertion; only these get the
              // directional entrance, so remounts and history never replay it.
            const items = node.matches('[data-chat-flow-kind]')
              ? [node]
              : Array.from(node.querySelectorAll('[data-chat-flow-kind]'))
            if (items.length === 0 && node.closest('[data-chat-flow-kind]') !== null) {
              PERF.trace('stage.skip', 'inside a row')
              continue
            }
              for (const item of items) {
                if (enteredRows.has(item)) continue
                if (item.hasAttribute('data-dsm-first-token')) continue
                enteredRows.add(item)
                if (switchHistory) continue
                // The row stage already owns the vertical axis: it grows the
                // row from zero on a 660ms curve. An entrance that ALSO travels
                // vertically — 8px down, plus a 0.985 scale whose origin keeps
                // moving as the box grows — puts two vertical motions on the
                // same content, and the pair is what reads as a bounce: the row
                // starts low, rises while the clamp reveals it, and the scale
                // settles on a different clock than the height. Rows therefore
                // settle on X only.
                //
                // Only a live turn plays: a session load inserts its whole
                // history in one commit, and starting dozens of 220ms
                // animations there was pure main-thread cost.
                if (!turnActive()) continue
                const kind = item.getAttribute('data-chat-flow-kind') ?? ''
                const fromRight = /user|steering/.test(kind)
                rowMotion.enter(item, {
                  translate: fromRight ? '6px 0' : '-6px 0',
                }, {
                  duration: 220 * motionScale(),
                  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  fill: 'none',
                }, undefined, { fade: false })
              }
              PERF.trace('dom.add', node.tagName.toLowerCase()
                + (node.getAttribute('data-chat-flow-kind') ? ':' + node.getAttribute('data-chat-flow-kind') : ''))
              // Rows inside an expanded process group are staged like any other
              // row. They used to be left to the host on the theory that the
              // group animates its own height; measured frame by frame, it does
              // not — each tool row landed at full height and the follow stepped
              // by one row (~21px) per insertion, which is the staircase seen in
              // the first 250ms after a send. A row that sits inside an already
              // staged box is still skipped by the guard below.
              // The live window already separates new content from history:
              // paging older history and session loads never pass turnActive().
              // Requiring a tail append here dropped the user row whenever the
              // host inserted it before an existing element (which is the
              // usual commit order) — that is why the bubble never played.
              if (!tailAppend && !turnActive()) continue
              if (switchHistory) continue
              // Stage the rows themselves, never an ancestor wrapper that
              // happens to contain rows: the document-root observer also sees
              // the new flow root / view wrapper, and clamping that whole box
              // from zero swallowed every individual row entrance. If the
              // added node is a non-row block/card inside the flow, it remains
              // the single candidate.
              const stageTargets = items.length > 0 ? items : [node]
              for (const target of stageTargets) {
                if (target !== activeFlow && !activeFlow.contains(target)) continue
                if (target === activeFlow) continue
                if (target.parentElement !== null
                  && target.parentElement.closest('[data-dsm-staged]') !== null) continue
                if (tailAppend) stage.tail.add(target)
                queueStage(target)
              }
            }
          }
          // Clamp before this callback returns: the observer is a microtask, so
          // the rows are never painted at their full height first.
          drainStageQueue()
          // Motion off/reduced (or a host-owned row) lands at its full height
          // without entering the stage. Pay the bridge reservation back in
          // this same commit: waiting 40ms let the extra spacer height paint
          // for two frames and then vanish (a 112px floor/scrollTop jump).
          if (bridge !== null && bridge.landed) payUnstagedBridgeNow()
          // A short live tail or delayed streaming row arrives in a later
          // commit; adopt it now instead of waiting for the next poll tick.
          if (switchHistory) adoptLiveRow()
          } finally { flowDone() }
        }
      }

      let resize = null
      let cardEl = null
      let cardFrame = 0
      let cardTries = 0
      /** The draft scroll viewport of the current card (cached per card). */
      let draftViewport = null

      /** Resolve (and cache) the draft's scroll viewport; the card as fallback. */
      function draftScrollport(panel) {
        if (draftViewport !== null && draftViewport.isConnected && panel.contains(draftViewport)) return draftViewport
        const editor = panel.querySelector('[contenteditable="true"]')
        let host = editor === null ? null : editor.parentElement
        while (host !== null && host !== panel) {
          if (/(auto|scroll|overlay)/.test(getComputedStyle(host).overflowY)) break
          host = host.parentElement
        }
        draftViewport = host !== null && host !== panel ? host : null
        return draftViewport === null ? panel : draftViewport
      }

      /**
       * Border-box height from a ResizeObserver record.
       *
       * The record is measured by the observer itself, so this costs no layout.
       * `getBoundingClientRect()` here forced a second layout in the same frame,
       * on a callback that runs on every frame of a collapse.
       * @param {ResizeObserverEntry[]} entries - records of one delivery.
       * @param {Element} element - observed element, for the fallback.
       * @returns {number} height in CSS pixels.
       */
      function observedHeight(entries, element) {
        const entry = entries.length === 0 ? null : entries[entries.length - 1]
        if (entry !== null && entry !== undefined) {
          const size = entry.borderBoxSize
          const box = Array.isArray(size) ? size[0] : size
          if (box !== undefined && box !== null && box.blockSize > 0) return box.blockSize
        }
        return element.getBoundingClientRect().height
      }

      /**
       * The draft scrollbar is invisible until the text actually overflows the
       * height cap; from then on it is shown. Only two layout numbers are read
       * and the ancestor walk happens once per card, so this is cheap enough to
       * run from the keyboard path.
       */
      /**
       * Scrollbar state for the draft, throttled.
       *
       * The editor fires `input` for far more than keystrokes (selection moves,
       * composition updates, autosave touches): a full turn measured 816 calls,
       * and one of them cost 23ms because it forced a layout. At most one sync
       * per 120ms, with one trailing pass so the final state is never missed.
       */
      function syncDraftScroll() {
        const now = performance.now()
        if (now - draftSyncedAt >= 120) {
          draftSyncedAt = now
          if (draftSyncTimer !== 0) { clearTimeout(draftSyncTimer); draftSyncTimer = 0 }
          syncDraftScrollNow()
          return
        }
        if (draftSyncTimer !== 0) return
        draftSyncTimer = window.setTimeout(() => {
          draftSyncTimer = 0
          draftSyncedAt = performance.now()
          syncDraftScrollNow()
        }, 120)
      }

      function syncDraftScrollNow() {
        if (!PERF.on) return syncDraftScrollInner()
        return PERF.time('draft:scrollbar', syncDraftScrollInner)
      }

      function syncDraftScrollInner() {
        const panel = card()
        if (panel === null) return
        // Never toggle while the card is animating: the viewport height is a
        // moving target there, so the bar would appear and vanish on every
        // frame of a newline animation.
        if (heightAnim !== null) return
        const viewport = draftScrollport(panel)
        if (viewport === panel) return
        // Keep the draft-height baseline current before any host commit grows
        // the card. clientHeight is already read below for overflow, so this
        // costs no extra layout and lets attachment-only growth be identified
        // as a non-draft change.
        if (viewport.clientHeight > 0) lastPortHeight = viewport.clientHeight
        // Hysteresis: show only once the draft really overflows, hide only when
        // it fits again. A one-pixel wobble at the cap must not repaint a bar.
        const overflow = viewport.scrollHeight - viewport.clientHeight
        const shown = panel.hasAttribute('data-dsm-draft-scrolls')
        const next = shown ? overflow > 0 : overflow > 4
        if (next === shown) return
        if (next) panel.setAttribute('data-dsm-draft-scrolls', '')
        else panel.removeAttribute('data-dsm-draft-scrolls')
      }

      function bindCard() {
        const next = card()
        if (next === null) {
          // Capped retry: a view without a composer must not poll forever.
          // Enter/click handlers re-enter bindCard(), resetting the path.
          if (cardTries++ < 300 && cardFrame === 0) {
            cardFrame = requestAnimationFrame(() => { cardFrame = 0; bindCard() })
          }
          return
        }
        cardTries = 0
        if (next === cardEl) return
        stopHeightAnimation()
        if (resize !== null) resize.disconnect()
        cardEl = next
        lastHeight = next.getBoundingClientRect().height
        const initialPort = draftScrollport(next)
        lastPortHeight = initialPort === next ? 0 : initialPort.getBoundingClientRect().height
        resize = new ResizeObserver(entries => {
          PERF.frame('ro:card')
          const roDone = PERF.mark('ro:card')
          try {
          if (!next.isConnected) {
            if (cardEl === next) cardEl = null
            bindCard()
            return
          }
          // Runs before any early return: the bridge must see every height the
          // card loses during the collapse, including frames where a height
          // animation already owns the element.
          const height = observedHeight(entries, next)
          PERF.trace('card.ro', height.toFixed(0) + 'px')
          trackBridge(height)
          // Eased in the delivery itself, not on the next frame.
          //
          // A ResizeObserver callback runs after layout and before paint, so
          // this is still inside the commit that produced the new height. A
          // `requestAnimationFrame` here belongs to the NEXT frame: the card
          // painted once at its new height — the wrapped line fully visible —
          // and only then snapped back to `begin` and grew again. That single
          // frame is the pop every newline used to produce.
          // The height comes from the observer's own record, so this costs no
          // layout at all.
          easeCardHeight(height)
          } finally { roDone() }
        })
        resize.observe(next)
      }

      let buttonObserver = null
      let boundButtonPanel = null
      let buttonFrame = 0
      let buttonTries = 0
      /** The send/stop control this observer animates. */
      const isCtaLabel = label => isSendLabel(label) || isStopLabel(label)

      /**
       * The action button's entrance, played once per button that arrives.
       *
       * Only nodes the host inserts are played. This used to run for every
       * button in the panel on any mutation the observer saw, which meant the
       * control the reader had been looking at since the first paint was marked
       * "new" by the first keystroke — and its entrance then ran on a button
       * that had been fully visible for minutes.
       */
      function enterButton(button) {
        const label = button.getAttribute('aria-label') ?? ''
        if (!isCtaLabel(label)) return
        if (button.dataset.dsmCta === label) return
        button.dataset.dsmCta = label
        if (off() || !hasAnimate()) return
        const scale = motionScale()
        if (!(scale > 0)) return
        // A new send control gets the same damped accent as the model
        // checkmark: it overshoots once, then settles instead of stopping
        // abruptly at the end of a cubic-bezier.
        rowMotion.play(button, [{ opacity: 0 }, { opacity: 1 }], {
          duration: 150 * scale, easing: EASE, fill: 'none',
        })
        rowMotion.play(button, [{ scale: 0.92 }, { scale: 1 }], {
          duration: SPRING_POP.millis * scale, easing: springTiming(SPRING_POP), fill: 'none',
        })
      }

      function bindButtons() {
        const panel = card()
        if (panel === null) {
          if (buttonTries++ < 300 && buttonFrame === 0) {
            buttonFrame = requestAnimationFrame(() => { buttonFrame = 0; bindButtons() })
          }
          return
        }
        buttonTries = 0
        if (panel === boundButtonPanel && buttonObserver !== null) return
        if (buttonObserver !== null) buttonObserver.disconnect()
        boundButtonPanel = panel
        // Everything already mounted counts as played: it predates the
        // observer, so it has been painted and must never be animated in.
        for (const button of panel.querySelectorAll('button[aria-label]')) {
          const label = button.getAttribute('aria-label') ?? ''
          if (isCtaLabel(label)) button.dataset.dsmCta = label
        }
        buttonObserver = new MutationObserver(records => {
          if (!panel.isConnected) {
            buttonObserver.disconnect()
            boundButtonPanel = null
            bindButtons()
            return
          }
          if (off()) return
          if (!hasAnimate()) return
          for (const record of records) {
            // A label change on a button that is already on screen is a state
            // swap, not an arrival: playing the entrance there blanks a
            // control the reader is using. The dataset is refreshed silently.
            if (record.type === 'attributes') {
              const button = record.target
              if (button instanceof Element) {
                const label = button.getAttribute('aria-label') ?? ''
                if (isCtaLabel(label)) button.dataset.dsmCta = label
              }
              continue
            }
            for (const node of record.addedNodes) {
              if (node.nodeType !== 1 || !(node instanceof Element)) continue
              if (node.matches('button[aria-label]')) enterButton(node)
              for (const button of node.querySelectorAll('button[aria-label]')) enterButton(button)
            }
          }
        })
        buttonObserver.observe(panel, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['aria-label'],
        })
      }

      /**
       * Turning master/chat motion off (or reduced-motion on) must also stop
       * the in-flight work that has no rAF left to notice it: a held row can
       * be clamped with a converged gap and no tick scheduled, and a composer
       * height animation can still own the port. Clear both at the boundary.
       */
      function onMotionGateChange() {
        if (!off()) return
        syncLiveLazy(false)
        if (reserveTail !== null || revealLag > 0.5 || reserveAnims.size > 0) resetGlide()
        if (stage.items.size > 0 || stage.dirty.size > 0) stageClearAll()
        if (heightAnim !== null || composerPin !== null) cancelCardHeight()
        cancelSettleGlide()
        if (sendView !== null) endSendView(true)
      }

      const unsubscribeSession = transcriptSignal.subscribe(() => {
        // The ghost and its marker belong to the transcript that went away;
        // do not let the clone float over the incoming conversation for the
        // rest of its lift.
        if (sendCleanup !== null) sendCleanup()
        // The queue and the pin belong to the transcript that just went away.
        stage.queued.clear()
        stage.tail.clear()
        stage.dirty.clear()
        stageClearAll()
        releaseComposerPin()
        pendingBridge = null
        finishBridge(false)
        // A leftover from a short spiral row belongs to the old transcript;
        // carrying it across a switch left a blank gap above the new composer.
        if (releaseResidual !== null) {
          releaseResidual.remove()
          releaseResidual = null
        }
        // The old conversation's live tail belongs to the old transcript; a
        // history load in the new one must not be adopted as a streaming row.
        liveUntil = 0
        liveCached = false
        liveCheckedAt = 0
        // Re-arm the scroller and the flow immediately. Without this the new
        // conversation waited for the 1s probe, and a conversation that was
        // already streaming when the user switched back did not follow at all.
        detachGlide()
        switchAt = isHeroTranscript(transcriptSignal.current()) ? 0 : performance.now()
        boundFlowEl = null
        bindFlow()
        adoptLiveRow()
        if (sessionRebind !== 0) clearTimeout(sessionRebind)
        sessionRebind = window.setTimeout(() => {
          sessionRebind = 0
          // The surface may still have been fading in at the first rAF.
          boundFlowEl = null
          bindFlow()
          adoptLiveRow()
          ensureGlide()
        }, 260)
      })

      // A low-frequency probe keeps the controller attached: the conversation
      // panel can be replaced wholesale (session switch, view change) after the
      // capped first bind, and without this the reveal and the bridge would go
      // quietly dead for the rest of the session.
      let watch = 0
      let sessionRebind = 0
      let switchAt = 0
      if (typeof MutationObserver === 'function') {
        gateObserver = new MutationObserver(onMotionGateChange)
        gateObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-dsm-motion', 'data-dsm-chat'],
        })
      }
      if (reduce !== null && typeof reduce.addEventListener === 'function') {
        onReduceChange = () => onMotionGateChange()
        reduce.addEventListener('change', onReduceChange)
      }
      ime.attach(document)
      document.addEventListener('keydown', onInput, true)
      document.addEventListener('input', onDraftInput, true)
      document.addEventListener('click', onClick, true)
      bindFlow()
      bindButtons()
      bindCard()
      const initialAdopt = window.setTimeout(() => { adoptLiveRow() }, 600)
      watch = window.setInterval(() => {
        if (document.hidden) return
        const staleFlow = boundFlowEl === null || !boundFlowEl.isConnected
        const staleScroller = scrollEl === null || !scrollEl.isConnected
        if (staleFlow || staleScroller) bindFlow()
        if (cardEl === null || !cardEl.isConnected) bindCard()
        if (turnOpen) {
          const busy = document.querySelector('[data-streaming], [data-chat-running], [data-holding]') !== null
          if (busy) turnIdleTicks = 0
          else if (++turnIdleTicks >= 2) { turnOpen = false; turnIdleTicks = 0; PERF.closeTurn() }
        }
        // The row stage holds the live tail row clamped so later text keeps
        // playing. Once the turn is over (including its 4s tail) the clamp and
        // the smoother must go, or a finished row would swallow future growth.
        const liveNow = turnActive()
        syncLiveLazy(liveNow)
        if (liveNow) ensureGlide()
        else detachGlide()
        if (!liveNow) releaseHeld()
        if (liveNow && stage.items.size === 0
          && switchAt !== 0 && performance.now() - switchAt < 3000) adoptLiveRow()
      }, 1000)
      return () => {
        unsubscribeSession()
        if (gateObserver !== null) gateObserver.disconnect()
        gateObserver = null
        if (reduce !== null && onReduceChange !== null && typeof reduce.removeEventListener === 'function') {
          reduce.removeEventListener('change', onReduceChange)
        }
        onReduceChange = null
        if (diagTimer !== 0) { clearInterval(diagTimer); diagTimer = 0 }
        if (draftSyncTimer !== 0) { clearTimeout(draftSyncTimer); draftSyncTimer = 0 }
        if (watch !== 0) clearInterval(watch)
        if (sessionRebind !== 0) { clearTimeout(sessionRebind); sessionRebind = 0 }
        if (initialAdopt !== 0) clearTimeout(initialAdopt)
        ime.detach(document)
        document.removeEventListener('keydown', onInput, true)
        document.removeEventListener('input', onDraftInput, true)
        document.removeEventListener('click', onClick, true)
        if (flowObserver !== null) flowObserver.disconnect()
        flowRecordsHandler = null
        setStageCharacterData(false)
        syncLiveLazy(false)
        if (buttonObserver !== null) buttonObserver.disconnect()
        if (resize !== null) resize.disconnect()
        detachScroller()
        if (flowFrame !== 0) cancelAnimationFrame(flowFrame)
        if (cardFrame !== 0) cancelAnimationFrame(cardFrame)
        if (buttonFrame !== 0) cancelAnimationFrame(buttonFrame)
        if (collapseFrame !== 0) { cancelAnimationFrame(collapseFrame); collapseFrame = 0 }
        collapseDropSetter = null
        if (heightAnim !== null) {
          const animation = heightAnim
          const target = heightAnimTarget
          heightAnim = null
          heightAnimTarget = null
          heightAnimTo = 0
          if (heightShrinkWatch !== null) { heightShrinkWatch.disconnect(); heightShrinkWatch = null }
          try { animation.cancel() } catch { /* settled */ }
          if (target !== null) target.style.removeProperty('height')
        }
        // Abort any in-flight send: cancels the ghost's lift and listeners,
        // then releases the marker. Nothing else is pinned, so there is no
        // latch to release and no inline height to clear.
        if (sendCleanup !== null) sendCleanup()
        rowMotion.dispose()
        stage.queued.clear()
        stage.tail.clear()
        stage.dirty.clear()
        releaseComposerPin()
        stageClearAll()
        clearBridge()
        if (releaseResidual !== null) {
          releaseResidual.remove()
          releaseResidual = null
        }
        delete document.documentElement.dataset.dsmSendHold
        document.querySelectorAll('[data-dsm-send-overlay]').forEach(node => node.remove())
        document.querySelectorAll('[data-dsm-send-ghost]').forEach(node => node.removeAttribute('data-dsm-send-ghost'))
        // Dataset markers are DOM too: drop the per-button and per-card
        // bookkeeping this controller wrote so an uninstalled layer leaves
        // the host's elements exactly as it found them.
        document.querySelectorAll('[data-dsm-cta]').forEach(node => { delete node.dataset.dsmCta })
        document.querySelectorAll('[data-dsm-draft-scrolls]').forEach(node => node.removeAttribute('data-dsm-draft-scrolls'))
      }
    }

    /* ================================================================== *
     * § 8 · Streaming output
     * The paragraph catch-up manager and the first-token hint.
     * ================================================================== */

    /**
     * While the turn that was just sent has produced nothing yet, one status
     * row reports that output is being waited for.
     *
     * The condition is deliberately narrow, because a status row that shows up
     * in the wrong place is worse than none at all:
     *   - it belongs to the turn this send claimed — its user bubble must still
     *     be the newest one, so scrollback, a session switch, or an older turn
     *     can never inherit it;
     *   - the turn must actually be running, so a failed or finished send shows
     *     nothing;
     *   - and nothing of that turn may be on screen yet: no streamed text, no
     *     context-injection row, no thinking card, no tool call, no error row.
     *
     * The row is inserted only after the bubble has landed and a beat has
     * passed, so the order the reader sees is always bubble → status. It is
     * removed on the first of any of those signals, or after 90s.
     *
     * The `[data-dsm-first-token]` marker keeps its historical name; it is only
     * a contract inside this bundle.
     *
     * @returns disposer removing listeners, timers and the row.
     */
    function installFirstTokenHint() {
      if (typeof document === 'undefined' || typeof MutationObserver !== 'function') {
        return () => {}
      }
      const reduce = reducedMotionQuery()
      /** How long the bubble gets to itself before the status row lands. */
      const AFTER_BUBBLE_MS = 160
      /** A claim whose bubble never arrives (a send that failed) is dropped. */
      const CLAIM_MS = 20000
      /** A claim older than this is no longer "the turn just started". */
      const SHOW_WINDOW_MS = 8000
      /** Minimum gap between two condition checks driven by flow mutations. */
      const HINT_CHECK_MS = 100
      /** Longest the status row may live, whatever happens. */
      const LIFETIME_MS = 90000
      /**
       * Rows that mean the turn has produced something, so the reader is no
       * longer waiting for the first token: a real process group (thinking /
       * tools), a tool card, a retry, a command, the turn tail, or the error
       * row of a stopped turn. Context-injection rows and the generic
       * `[data-step-process]` seat are deliberately absent: both hosts mount
       * that seat (and context rows) alongside the bubble before any output.
       * Real elapsed work inside it carries its own `think` / call-id marker.
       */
      const TURN_CONTENT = [
        '[data-chat-flow-kind="turn-error"]',
        '[data-chat-flow-kind="turn-tail"]',
        '[data-chat-flow-kind="model-retry"]',
        '[data-chat-flow-kind="command"]',
        '[data-chat-call-id]',
        '[data-variant="think"]',
      ].join(', ')
      /** Blocks that carry streamed output (a mounted row alone is not output). */
      const OUTPUT_BLOCKS = '[data-streaming] p, [data-streaming] li, [data-streaming] pre, [data-streaming] td, [data-streaming] th, [data-streaming] h1, [data-streaming] h2, [data-streaming] h3, [data-streaming] h4, [data-streaming] h5, [data-streaming] h6'
      const ime = createImeGuard()

      let waiting = false
      /** The user row this claim belongs to; null until the host commits it. */
      let bubble = null
      /** The newest user row at claim time: anything newer is this send's. */
      let anchor = null
      let claimedAt = 0
      let row = null
      let rowClosing = false
      let openAnim = null
      let closeAnim = null
      let poll = 0
      let timeout = 0
      let observer = null
      /** Deferred insert, so the status row never shares a frame with the bubble. */
      let showTimer = 0
      /** `blocked()` walks every live region; a quarter second is plenty. */
      let blockedAt = 0
      let blockedValue = false
      let ensuredAt = 0

      document.querySelectorAll('[data-dsm-first-token]').forEach(node => node.remove())

      function finalizeClaim() {
        waiting = false
        bubble = null
        if (poll !== 0) { clearInterval(poll); poll = 0 }
        if (timeout !== 0) { clearTimeout(timeout); timeout = 0 }
        if (showTimer !== 0) { clearTimeout(showTimer); showTimer = 0 }
        if (observer !== null) { observer.disconnect(); observer = null }
      }

      function clearRowNow() {
        const element = row
        row = null
        rowClosing = false
        const opening = openAnim
        const closing = closeAnim
        openAnim = null
        closeAnim = null
        if (opening !== null) { try { opening.cancel() } catch { /* settled */ } }
        if (closing !== null) { try { closing.cancel() } catch { /* settled */ } }
        if (element !== null) element.remove()
      }

      /** Collapse the status row instead of erasing it in a single frame. */
      function collapseRow() {
        if (row === null) { rowClosing = false; return }
        if (rowClosing) return
        const element = row
        rowClosing = true
        const scale = motionScale()
        if (motionOff() || chatOff() || isReduced(reduce) || !(scale > 0) || !hasAnimate()) {
          clearRowNow()
          return
        }
        const style = getComputedStyle(element)
        const live = element.getBoundingClientRect().height
        if (!(live > 0.5)) { clearRowNow(); return }
        const mt = Number.parseFloat(style.marginTop) || 0
        const mb = Number.parseFloat(style.marginBottom) || 0
        const opening = openAnim
        openAnim = null
        if (opening !== null) { try { opening.cancel() } catch { /* settled */ } }
        element.style.overflow = 'hidden'
        element.setAttribute('aria-hidden', 'true')
        // Ease in and out over a little longer than the opening pulse. A
        // front-loaded 180ms curve dropped several pixels of hint height in
        // its first frame; the host's tail follow then moved the bubble with
        // it in one step. The gentle midpoint keeps that host follow below a
        // pixel per frame at the start while still clearing the slot promptly.
        const duration = 260 * scale
        const animation = safeAnimate(element, [
          { height: `${live.toFixed(2)}px`, marginTop: `${mt}px`, marginBottom: `${mb}px` },
          { height: '0px', marginTop: '0px', marginBottom: '0px' },
        ], { duration, easing: 'cubic-bezier(0.37, 0, 0.63, 1)', fill: 'forwards' })
        if (animation === null) { clearRowNow(); return }
        // Own the viewport for the frames this collapse writes layout in.
        // The scroll-top decrease it causes is the host following the shrink,
        // not a new distance to compensate on top of the shrink itself.
        hintLayoutMotion.until = Math.max(hintLayoutMotion.until, performance.now() + duration + 120)
        closeAnim = animation
        let done = false
        const settle = () => {
          if (done) return
          done = true
          if (closeAnim === animation) closeAnim = null
          clearRowNow()
        }
        animation.onfinish = settle
        animation.oncancel = () => {
          if (done) return
          done = true
          if (closeAnim === animation) closeAnim = null
          if (row === element) clearRowNow()
        }
      }

      function finish(immediate = false) {
        const hadRow = row !== null
        finalizeClaim()
        if (immediate) { clearRowNow(); return }
        if (hadRow) collapseRow()
      }

      /** The newest user/steering row, or null before the first one exists. */
      function newestUser() {
        const users = document.querySelectorAll('[data-chat-flow-kind="user"], [data-chat-flow-kind="steering"]')
        return users.length === 0 ? null : users[users.length - 1]
      }

      /** Real streamed output: a block that actually carries text. */
      function hasOutput() {
        for (const block of document.querySelectorAll(OUTPUT_BLOCKS)) {
          if ((block.textContent ?? '').trim() !== '') return true
        }
        return false
      }

      /** Anything of this turn is on screen already. */
      function turnHasContent() {
        if (bubble === null) return false
        for (let node = bubble.nextElementSibling; node !== null; node = node.nextElementSibling) {
          if (node.hasAttribute('data-dsm-first-token')) continue
          // The host mounts the assistant row — and marks it streaming — before
          // the first token. From that moment the turn is producing, not
          // waiting, so the status row must not claim it.
          if (node.hasAttribute('data-streaming') || node.querySelector('[data-streaming]') !== null) return true
          if (node.matches(TURN_CONTENT)) return true
          if (node.querySelector(TURN_CONTENT) !== null) return true
        }
        return false
      }

      /**
       * The turn is actually in flight.
       *
       * The composer's stop control is the one signal that exists before the
       * assistant row is mounted — without it "waiting" would start only after
       * the thing it is waiting for had already appeared.
       *
       * `[data-streaming]` is deliberately NOT a qualifier: it means output has
       * begun. Waiting for the first token and already streaming cannot both be
       * true, and a row that is streaming is retired by `turnHasContent`.
       */
      function running() {
        if (document.querySelector('[data-chat-running]') !== null) return true
        if (document.querySelector('[data-holding]') !== null) return true
        for (const button of document.querySelectorAll('[data-composer-card] button[aria-label]')) {
          if (isStopLabel(button.getAttribute('aria-label') ?? '')) return true
        }
        return false
      }

      // An analysis/safety/prompt-injection status means the turn is doing
      // something else first; the status row must not claim it. Throttled: it
      // walks every live region in the document.
      function blocked() {
        const now = performance.now()
        if (now - blockedAt < 250) return blockedValue
        blockedAt = now
        blockedValue = false
        for (const node of document.querySelectorAll('[role="status"], [aria-live]')) {
          if (node.hasAttribute('data-dsm-first-token')) continue
          const text = (node.textContent ?? '').trim()
          if (text === '') continue
          if (/分析|审查|审核|安全|注入|injection|analysis|moderat|policy|safety/i.test(text)) { blockedValue = true; break }
        }
        return blockedValue
      }

      /**
       * Definitive: the claim is over.
       *
       * Only terminal facts belong here. "Not visible yet" is the other
       * question — see `shouldShow` — and must not retire the claim, or a turn
       * that takes a moment to start would never show the row.
       */
      function shouldAbandon() {
        if (performance.now() - claimedAt > LIFETIME_MS) return true
        if (bubble === null) return performance.now() - claimedAt > CLAIM_MS
        if (!bubble.isConnected) return true
        // Another send took over, so this row is stale.
        if (newestUser() !== bubble) return true
        if (hasOutput()) return true
        if (turnHasContent()) return true
        if (blocked()) return true
        return false
      }

      /** Everything `shouldAbandon` says, plus the row is worth showing now. */
      function shouldShow() {
        if (!waiting || row !== null) return false
        // Only the first moments of a turn are "waiting for the first token". A
        // turn whose request was slow to start must not grow a status row ten
        // seconds in: by then it is a stall, not the beginning of an answer.
        if (performance.now() - claimedAt > SHOW_WINDOW_MS) return false
        return running()
      }

      function ensure() {
        PERF.frame('hint')
        if (!waiting) return
        // Driven by the flow observer, so it runs for every mutation the turn
        // produces. The poll below already guarantees a 200ms cadence; a batch
        // of mutations must not add a document walk each.
        const now = performance.now()
        if (now - ensuredAt < HINT_CHECK_MS) return
        ensuredAt = now
        const hintDone = PERF.mark('hint:ensure')
        try {
          if (shouldAbandon()) { finish(); return }
          // The bubble: learn which user row this claim owns, once.
          if (bubble === null) {
            const newest = newestUser()
            if (newest === null || newest === anchor) return
            bubble = newest
          }
          if (!shouldShow() || !running()) return
          if (showTimer !== 0) return
          // Give the bubble its own entrance before adding a row below it, so
          // the two never land in the same frame.
          showTimer = window.setTimeout(() => { showTimer = 0; place() }, AFTER_BUBBLE_MS)
        } finally { hintDone() }
      }

      /** Insert the status row directly under the bubble, opened rather than dropped in. */
      function place() {
        if (!waiting) return
        if (shouldAbandon()) { finish(); return }
        if (bubble === null || !running() || row !== null) return
        row = document.createElement('div')
        row.setAttribute('data-dsm-first-token', '')
        row.setAttribute('role', 'status')
        row.textContent = '正在等待输出'
        rowClosing = false
        bubble.after(row)
        openRow(row)
      }

      /**
       * Open the status row instead of dropping it in at full height.
       *
       * It lands between the bubble and the answer, so every pixel of it pushes
       * the transcript. At full height the host's follow jumped by the row plus
       * its flow gap in one frame — a visible 40px step right after sending. The
       * row is ours, so it is opened on the same curve as every other entrance.
       * @param {Element} element - the status row, already inserted.
       */
      function openRow(element) {
        const scale = motionScale()
        // The status row still appears as a static hint when motion is
        // reduced or the chat zone is off; only its 180ms height opening is
        // skipped. It must never be the one animation left running.
        if (motionOff() || chatOff() || isReduced(reduce) || !(scale > 0) || !hasAnimate()) return
        const style = getComputedStyle(element)
        const height = element.getBoundingClientRect().height
        if (!(height > 1)) return
        const gap = Number.parseFloat(style.marginTop) || 0
        const bottom = Number.parseFloat(style.marginBottom) || 0
        element.style.overflow = 'hidden'
        const animation = safeAnimate(element, [
          { height: '0px', marginTop: '0px', marginBottom: '0px' },
          { height: `${Math.round(height)}px`, marginTop: `${Math.round(gap)}px`, marginBottom: `${Math.round(bottom)}px` },
        ], { duration: 180 * scale, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' })
        if (animation === null) { element.style.removeProperty('overflow'); return }
        openAnim = animation
        let done = false
        // Hand the row back to the stylesheet at exactly the size it already
        // shows, so removing the inline styles cannot move it.
        const release = () => {
          if (done) return
          done = true
          if (openAnim === animation) openAnim = null
          if (closeAnim !== null || row !== element) return
          element.style.removeProperty('height')
          element.style.removeProperty('margin-top')
          element.style.removeProperty('margin-bottom')
          element.style.removeProperty('overflow')
        }
        animation.onfinish = release
        animation.oncancel = release
      }

      function begin() {
        // A new send always re-arms: its own bubble, its own window.
        finish(true)
        sendSignal.note()
        bubble = null
        // A send while a turn is already running is a steering message or a
        // queued follow-up: the turn did not "just start", and the row would sit
        // under a bubble whose answer is already being written above it.
        if (running()) { waiting = false; return }
        anchor = newestUser()
        claimedAt = performance.now()
        waiting = true
        // Out of the send task: this is the frame that commits the message and
        // starts the bubble, and the status row cannot be needed before that
        // commit anyway. Nothing here is allowed to compete with it.
        window.setTimeout(ensure, 0)
        if (poll === 0) poll = window.setInterval(ensure, 200)
        if (timeout !== 0) clearTimeout(timeout)
        timeout = window.setTimeout(finish, LIFETIME_MS)
        if (observer === null) {
          const flow = document.querySelector('[data-slot="conversation.chat.flow"]')
          if (flow !== null) {
            observer = new MutationObserver(() => {
              PERF.count('hint:mutate')
              ensure()
            })
            observer.observe(flow, { childList: true, subtree: true })
          }
        }
      }

      function onClick(event) {
        const target = event.target
        if (!(target instanceof Element)) return
        const button = target.closest('[data-composer-card] button[aria-label]')
        if (button === null) return
        const label = button.getAttribute('aria-label') ?? ''
        if (isStopLabel(label)) return
        if (!isSendLabel(label)) return
        if (hasOpenPopup()) return
        begin()
      }

      function hasOpenPopup() {
        for (const element of document.querySelectorAll('[role="menu"], [role="listbox"], [data-menu-popup]')) {
          if (element.hasAttribute('data-dsm-ghost') || element.hasAttribute('inert')) continue
          if (element.getClientRects().length > 0) return true
        }
        return false
      }

      function onKey(event) {
        if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.repeat) return
        // An IME candidate confirm or a bare Enter must not claim the turn;
        // the guard also covers WebKit's post-compositionend closing keydown.
        if (ime.isIme(event)) return
        const target = event.target
        if (!(target instanceof Element) || target.closest('[data-composer-card]') === null) return
        const editor = target.closest('[contenteditable="true"]')
        if (editor === null || (editor.textContent ?? '').trim() === '') return
        if (hasOpenPopup()) return
        begin()
      }

      ime.attach(document)
      document.addEventListener('click', onClick, true)
      document.addEventListener('keydown', onKey, true)
      return () => {
        ime.detach(document)
        document.removeEventListener('click', onClick, true)
        document.removeEventListener('keydown', onKey, true)
        finish(true)
      }
    }

    /* ------------------------------------------------------------------ *
     * Streaming paragraph reveal — the "total manager".
     *
     * A paragraph that gains a wrapped line reflows in a single frame, so the
     * new line lands while the reader is still reading the previous one. One
     * manager owns every block that is still being written and chases its
     * real height instead of letting it jump.
     *
     * Model (per tracked block):
     *   total    — the block's natural layout height (measured unclipped)
     *   revealed — how much of that height is currently laid out / shown
     *   pending  — total − revealed, the height not shown yet
     *
     * The block's inline `height` is pinned to `revealed`, so the transcript
     * genuinely grows a few pixels per frame: the flow outputs downward, the
     * scrollbar follows, and the host's own tail-follow lands on the same
     * floor as this manager — no clipping tricks, therefore no dead space
     * under a half-revealed paragraph.
     *
     * Reveal law, per frame:
     *   step = pending × (1 − exp(−dt / TAU))
     * A big backlog advances fast; a nearly caught-up block creeps in slowly.
     * Two guards guarantee the animation finishes:
     *   - MIN_RATE is a per-frame floor, so the curve can never stall short
     *     of its target, and SNAP_PX folds the last sub-pixel away.
     *   - A block that stopped streaming drains at FINAL_RATE, so a finished
     *     paragraph closes out instead of trailing the model forever.
     *
     * Scrolling: while the reader is following, the floor is re-pinned every
     * frame (the growth is already smooth, so this reads as the text pushing
     * the viewport). A reader who has scrolled away is never yanked: their
     * viewport is left exactly where it is and the content grows below it.
     *
     * Teardown: an entry is dropped as soon as its element is disconnected, it
     * no longer sits inside `[data-streaming]`, and it has finished revealing.
     * That releases the block's inline height and the shared observer with it,
     * so a long session accumulates no listeners.
     * ------------------------------------------------------------------ */
    function installStreamingReveal() {
      if (
        typeof document === 'undefined'
        || typeof MutationObserver !== 'function'
        || typeof requestAnimationFrame !== 'function'
        || typeof getComputedStyle !== 'function'
      ) {
        return () => {}
      }
      // The whole controller exists to chase per-paragraph heights, and that
      // feature is off (see PARAGRAPH_REVEAL). Everything left in here would be
      // pure overhead on the hot path: a MutationObserver on the streaming root
      // firing on every token, and a 600ms probe that re-queries the scroller
      // and reads its geometry twice — two forced layouts per second, forever,
      // for a manager with nothing to manage.
      if (!PARAGRAPH_REVEAL) return () => {}

      const reduce = reducedMotionQuery()
      const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6'
      /** Time constant of the catch-up curve; shorter = snappier. */
      const TAU_MS = 110
      /** Per-frame floor so a tiny backlog still closes. */
      const MIN_RATE = 0.12
      /** A block that stopped streaming drains at this rate. */
      const FINAL_RATE = 0.5
      /** Below this many pixels the block counts as fully revealed. */
      const SNAP_PX = 0.4
      /** Past this distance the reader is considered to have left the tail. */
      const FOLLOW_AWAY = 120
      /** Within this distance they are following again. */
      const FOLLOW_BACK = 24
      /** Frames an idle entry may survive as a safety net (≈10s at 60fps). */
      const IDLE_TTL = 600

      let root = null
      let observer = null
      let scroller = null
      let probe = 0
      let frame = 0
      let lastTs = 0
      /** Time accumulated for the throttled reveal pass. */
      let pendingDt = 0
      let lastPinTop = -1
      let follow = true
      // Height only changes when the DOM mutates, so a pass re-discovers and
      // re-measures only after a mutation instead of forcing a layout every
      // frame.
      let dirty = true
      /** @type {Map<Element, { revealed: number, total: number, idle: number }>} */
      const blocks = new Map()

      const off = () => motionOff() || chatOff() || isReduced(reduce)
      /** Streaming state of the whole map, resolved once per frame. */
      let rootStreaming = false

      /* --- measurement -------------------------------------------------- */

      function resolveScroller() {
        if (scroller !== null && scroller.isConnected) return scroller
        scroller = resolveConversationScroller()
        return scroller
      }

      function floorOf(element) {
        return element.scrollHeight - element.clientHeight
      }

      /**
       * Natural height of the block. `scrollHeight` reports the full content
       * height even while our inline height clamps the box, so the catch-up
       * target is read without removing and re-adding the clamp every frame
       * (that would force two layouts per block per frame).
       */
      /**
       * Natural height of a clamped block, read WITHOUT lifting the clamp.
       *
       * Lifting it for the measurement forced a layout in which the transcript
       * was briefly taller than what is on screen; anything that read the floor
       * in that window (the host's tail follow, our own pin) scrolled up, and
       * restoring the clamp pulled the view back — the up-then-back jitter seen
       * when a new line wraps. With `overflow: hidden` the scrollHeight of the
       * clamped box is the content height, so a single read answers without
       * ever exposing a taller layout.
       */
      function measure(element) {
        PERF.read('stream:measure')
        return Math.max(element.scrollHeight, element.getBoundingClientRect().height)
      }

      function applyReveal(element, revealed, total) {
        if (revealed >= total - SNAP_PX) {
          element.style.removeProperty('height')
          element.style.removeProperty('overflow')
          return
        }
        // `hidden`, not `clip`: scrollHeight must report the laid-out content so
        // the target can be read without lifting the clamp (see measure).
        element.style.overflow = 'hidden'
        const next = `${Math.max(0, revealed).toFixed(2)}px`
        // Re-writing an identical height still invalidates style; skip it.
        if (element.style.getPropertyValue('height') !== next) element.style.height = next
      }

      function releaseBlock(element) {
        element.style.removeProperty('height')
        element.style.removeProperty('overflow')
      }

      /* --- bookkeeping --------------------------------------------------- */

      function collect() {
        if (root === null) return
        if (dirty) {
          dirty = false
          discover()
        }
        prune()
      }

      /** Re-read the tracked blocks after a mutation (the only costly pass). */
      function discover() {
        if (!PARAGRAPH_REVEAL) return
        // Collect first, then measure only what can still change.
        //
        // Re-measuring every paragraph on every mutation batch forced one
        // layout per block per batch, and a block that had already finished
        // revealing was re-measured forever just because text was appended
        // somewhere further down the answer — that is the wobble felt when a
        // running answer grows. A block is settled for good as soon as another
        // block follows it; only the tail block stays managed.
        const list = []
        for (const element of root.querySelectorAll(BLOCKS)) {
          // Only leaves are tracked: an ancestor (li > p, a wrapper around
          // paragraphs) measures its own children, and a child that is being
          // clamped makes the parent's height a function of the child's
          // reveal — a measurement feedback loop that also lets the parent's
          // clip swallow what the child just revealed.
          if (element.querySelector(BLOCKS) !== null) continue
          // A row that is still playing its own height entrance owns its
          // content: clipping the text as well would double-clip it.
          if (element.closest('[data-dsm-staged]') !== null) continue
          if (blocks.get(element)?.settled === true) continue
          list.push(element)
        }
        const tail = list.length - 1
        for (let index = 0; index < list.length; index += 1) {
          const element = list[index]
          const state = blocks.get(element)
          const total = measure(element)
          if (total <= 0) {
            if (state !== undefined) {
              releaseBlock(element)
              blocks.delete(element)
            }
            continue
          }
          if (state === undefined) {
            // A block is born at its first rendered height, not at zero: the
            // host follows the tail on every content resize, so clamping a
            // fresh paragraph back to 0 would scroll it up and then drag it
            // down again — a visible bounce per paragraph. Growth after that
            // first frame is what animates, which is the part the reader
            // actually watches.
            blocks.set(element, { revealed: total, total, idle: 0, settled: false })
            continue
          }
          state.total = total
          if (state.revealed > total) state.revealed = total
          if (index < tail && state.revealed >= total - SNAP_PX) {
            // Another block follows: this one is finished, so stop measuring it.
            state.settled = true
            releaseBlock(element)
          }
        }
      }

      /**
       * Drop entries that are finished — the per-paragraph listener teardown.
       * The root streaming flag is resolved once per frame, so this never walks
       * the ancestor chain per block. The idle counter is a safety net for a
       * host that leaves data-streaming mounted: without it those entries and
       * their inline heights would accumulate for the rest of the session.
       */
      function prune() {
        for (const [element, state] of blocks) {
          const gone = !element.isConnected || !root.contains(element)
          const finished = !rootStreaming && state.total - state.revealed <= SNAP_PX
          const expired = state.idle > IDLE_TTL
          if (!gone && !finished && !expired) continue
          releaseBlock(element)
          blocks.delete(element)
        }
      }

      function advance(dt) {
        for (const [element, state] of blocks) {
          const pending = state.total - state.revealed
          if (pending <= SNAP_PX) {
            // Idle blocks stay in the map (their height may still grow) but
            // cost nothing: no style write, no layout read.
            state.idle += 1
            if (state.revealed !== state.total) {
              state.revealed = state.total
              applyReveal(element, state.total, state.total)
            }
            continue
          }
          state.idle = 0
          const step = rootStreaming ? revealRate(state.total, dt) : FINAL_RATE
          state.revealed = Math.min(state.total, state.revealed + pending * step)
          applyReveal(element, state.revealed, state.total)
        }
      }

      function hasPending() {
        for (const state of blocks.values()) {
          if (state.total - state.revealed > SNAP_PX) return true
        }
        return false
      }

      /* --- follow -------------------------------------------------------- */

      function pin() {
        if (scroller === null || !scroller.isConnected) return
        // Another controller is animating the viewport (row reveal, bridge
        // hold, back-to-bottom): its write wins for the duration.
        if (viewportHeld()) return
        const floor = floorOf(scroller)
        if (floor - scrollTopNow(scroller) <= 0.5) return
        setScrollTopNow(scroller, floor)
        lastPinTop = scrollTopNow(scroller)
      }

      function recomputeFollow() {
        if (scroller === null) return
        const away = floorOf(scroller) - scrollTopNow(scroller)
        if (away > FOLLOW_AWAY) follow = false
        else if (away <= FOLLOW_BACK) follow = true
      }

      function onScroll() {
        if (scroller === null) return
        // Ignore the echo of our own pin by value, not by time: while streaming
        // the floor grows every frame, so a time window would swallow every
        // real scroll made by the reader and latch them to the tail.
        if (Math.abs(scrollTopNow(scroller) - lastPinTop) <= 1) return
        lastPinTop = scrollTopNow(scroller)
        recomputeFollow()
      }

      /* --- frame loop ----------------------------------------------------- */

      function schedule() {
        if (!PARAGRAPH_REVEAL) return
        if (frame !== 0) return
        frame = requestAnimationFrame(tick)
      }

      function tick(now) {
        frame = 0
        PERF.frame('stream')
        const tickDone = PERF.mark('stream:frame')
        try {
        if (off()) {
          releaseAll()
          return
        }
        resolveScroller()
        rootStreaming = root !== null && root.isConnected
          && (root.hasAttribute('data-streaming') || root.closest('[data-streaming]') !== null)
        const dt = lastTs === 0 ? 16 : Math.min(64, Math.max(0, now - lastTs))
        lastTs = now
        collect()
        // Writing a height invalidates layout, and on a long transcript the
        // follow-up layout is the expensive part. Advancing every other frame
        // (a 32ms budget, carried in dt so the 660ms calibration is unchanged)
        // halves those layouts; the motion stays smooth because the step grows
        // with the elapsed time.
        pendingDt += dt
        if (pendingDt >= 32 || !hasPending()) {
          const step = pendingDt
          pendingDt = 0
          advance(step)
        }
        // Pin only while something is actually being revealed: an idle probe
        // must never move the viewport (that would fight the row-level reveal
        // and yank a reader who is parked at the floor for no reason).
        if (follow && hasPending()) pin()
        if (hasPending()) frame = requestAnimationFrame(tick)
        else lastTs = 0
        } finally { tickDone() }
      }

      function releaseAll() {
        for (const element of blocks.keys()) releaseBlock(element)
        blocks.clear()
        lastTs = 0
      }

      /* --- binding -------------------------------------------------------- */

      function detachScroller() {
        if (scroller === null) return
        scroller.removeEventListener('scroll', onScroll)
      }

      function bind() {
        // Several surfaces can be streaming at once (a reasoning body and the
        // answer). The answer is the later one in document order and is the
        // one that holds paragraphs, so prefer the last streaming root that
        // actually contains text blocks.
        const candidates = document.querySelectorAll('[data-streaming]')
        let next = null
        for (const candidate of candidates) {
          if (candidate.querySelector(BLOCKS) !== null) next = candidate
        }
        if (next === null && candidates.length > 0) next = candidates[candidates.length - 1]
        if (next !== root) {
          if (observer !== null) observer.disconnect()
          observer = null
          // Keep blocks that live in the new root: a stream that switches from
          // a reasoning body to the answer must not snap the previous blocks
          // back to full height while they are still revealing.
          if (next !== null) {
            for (const [element, state] of blocks) {
              if (!next.contains(element)) {
                releaseBlock(element)
                blocks.delete(element)
              }
            }
          } else {
            releaseAll()
          }
          root = next
          dirty = true
          detachScroller()
          scroller = null
          if (next === null) return
          resolveScroller()
          if (scroller !== null) {
            scroller.addEventListener('scroll', onScroll, { passive: true })
            recomputeFollow()
          }
          observer = new MutationObserver(() => {
            dirty = true
            schedule()
          })
          observer.observe(next, { characterData: true, childList: true, subtree: true })
        }
        resolveScroller()
        if (scroller !== null) {
          recomputeFollow()
        }
        schedule()
      }

      let seenEpoch = transcriptSignal.epoch
      const unsubscribeSession = transcriptSignal.subscribe(() => {
        // Another transcript: drop every block from the previous one and bind
        // again, so coming back re-attaches to the new stream surface.
        releaseAll()
        root = null
        dirty = true
        seenEpoch = transcriptSignal.epoch
      })
      bind()
      probe = window.setInterval(() => {
        if (off()) {
          releaseAll()
          return
        }
        if (seenEpoch !== transcriptSignal.epoch) {
          seenEpoch = transcriptSignal.epoch
          releaseAll()
          root = null
          dirty = true
        }
        bind()
      }, 600)

      return () => {
        unsubscribeSession()
        clearInterval(probe)
        if (observer !== null) observer.disconnect()
        if (frame !== 0) {
          cancelAnimationFrame(frame)
          frame = 0
        }
        releaseAll()
        detachScroller()
        observer = null
        root = null
        scroller = null
      }
    }

    /**
     * Conversation switching.
     *
     * Announces the replacement detected by `transcriptSignal` to every other
     * controller, and plays the incoming conversation in: the reveal re-binds,
     * the stage queue is cleared and the composer pin is released instead of
     * pointing at detached nodes, so the listeners feel continuous when the
     * user comes back.
     *
     * The entrance itself is played from inside the MutationObserver callback
     * that inserted the new conversation. That callback is a microtask of the
     * commit task, so it runs before the browser paints the new transcript —
     * which is the whole point. This used to be a 500ms interval, so the switch
     * was found up to half a second after the reader could already read it, and
     * the 10px slide that followed pulled a page that was sitting still: the
     * "switched, showed everything, then got yanked and dropped" report.
     *
     * Nothing here may wait a frame either. A `requestAnimationFrame` scheduled
     * from a callback that the host also ran during the rendering steps fires
     * after the paint, so the same defect would come back through the other
     * door; when the entrance cannot start in the inserting commit it is
     * dropped instead (see `transcriptSignal.take`).
     */
    function installSessionMotion() {
      if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}
      if (typeof MutationObserver !== 'function') return () => {}

      const reduced = () => window.matchMedia !== undefined
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
      const engine = createMotionEngine()

      /** Anything the host marks on a conversation row. */
      const ROWS = '[data-chat-flow-kind], [data-chat-flow-key], [data-chat-node-key], [data-chat-anchor-key]'
      /** How long a switch may wait for its rows before the debt is dropped. */
      const OWED_MS = 1200

      /**
       * The entrance owed to a switch whose rows are not in the same commit
       * (history still loading, hero swapping in). Armed for one task: the
       * callback that adds the rows plays it, before those rows are painted.
       */
      let owed = 0
      let rowsSeen = false

      const rowsIn = element => element !== null && element.querySelector(ROWS) !== null

      function play(element) {
        if (element === null || !element.isConnected) return
        if (reduced() || motionOff() || chatOff() || !(motionScale() > 0) || !hasAnimate()) return
        // Translate only. Opacity on this subtree would (a) disable
        // backdrop-filter for every glass surface inside it and (b) promote the
        // whole transcript to a composited layer for 240ms; the slide alone is
        // enough and stays on the compositor.
        engine.play(element, [{ translate: '0 10px' }, { translate: '0 0' }], {
          duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none',
        })
      }

      // One observer for the whole document: the container can survive the
      // switch (its `data-conversation-session` changes) or be replaced with
      // its session already set, and both have to be caught in the commit that
      // produced them. It is cheap on purpose — the cached container is
      // connected and no switch is owed, so a streaming batch costs one
      // `isConnected` check here and nothing else.
      const watcher = new MutationObserver(() => {
        transcriptSignal.sync()
        const fresh = transcriptSignal.take()
        const element = transcriptSignal.current()
        const session = transcriptSignal.session
        // Hero screens are not a switch. Clearing on the null identity also
        // drops any unfulfilled debt from the conversation we just left; it
        // must never survive into the next conversation's first message.
        if (session === null) {
          owed = 0
          rowsSeen = false
          return
        }
        if (fresh !== null) {
          // A brand-new conversation also has a session id in this host, but
          // its hero screen carries data-content-phase="hero". There is no
          // history to wait for; arming `owed` here later slid the first
          // message of the new chat as if it were a switch.
          if (isHeroTranscript(element)) {
            owed = 0
            rowsSeen = false
            return
          }
          owed = performance.now() + OWED_MS
          rowsSeen = false
        }
        if (owed === 0) return
        if (performance.now() > owed) {
          owed = 0
          rowsSeen = false
          return
        }
        const rows = rowsIn(element)
        if (rows && !rowsSeen) {
          // The rows that make the new conversation readable are in this very
          // batch: the entrance begins before they are ever painted.
          owed = 0
          rowsSeen = true
          play(element)
          return
        }
        if (rows) rowsSeen = true
        else if (performance.now() > owed) owed = 0
      })

      // Page load is the baseline, not a switch.
      transcriptSignal.sync()
      rowsSeen = rowsIn(transcriptSignal.current())
      try {
        watcher.observe(document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-conversation-session'],
        })
      } catch {
        return () => {}
      }
      return () => {
        watcher.disconnect()
        engine.dispose()
        owed = 0
      }
    }

    /* ================================================================== *
     * § 9 · Module entry
     * ================================================================== */

    return {
      inject: ['slots'],
      apply(ctx) {
        // Module evaluation prints one line; this prints only when the entry
        // actually activates and installs every controller. If the boot
        // manifest imported a stale revision, only the first line appears.
        try { console.info('%c[dsh-better-ui-motion]', 'color:#00a3a3;font-weight:600', 'v1.3.3 active (19 controllers)') } catch { /* console gone */ }
        // Every controller is effect-owned and failure-isolated. Installers
        // preflight their capabilities BEFORE attaching anything (see the
        // invariants at the top of this file), so the catch below can only
        // ever observe a controller that attached nothing yet.
        const report = (name, error) => {
          try { ctx.logger?.warn?.('[dsh-better-ui-motion] %s failed: %o', name, error) } catch { /* logger unavailable */ }
        }
        const guarded = (name, install) => ctx.effect(() => {
          try {
            const dispose = install()
            return typeof dispose === 'function' ? dispose : () => {}
          } catch (error) {
            // A controller that cannot install must not take the layer down,
            // but a silent swallow would hide real breakage (a renamed host
            // contract, a missing API) for the whole session.
            report(name, error)
            return () => {}
          }
        }, name)
        guarded('flow motion: conversation stylesheet', () => {
          const head = document.head ?? document.documentElement
          // Drop a sheet left by an earlier generation, then own this one.
          document.getElementById(STYLE_ID)?.remove()
          const style = document.createElement('style')
          style.id = STYLE_ID
          style.setAttribute('data-dsh-flow-motion', '')
          style.textContent = CSS
          head.append(style)
          return () => { style.remove() }
        })
        guarded('flow motion: settings', installSettings)
        guarded('flow motion: disclosure layout', installDisclosureMotion)
        guarded('flow motion: model label', installModelLabelMotion)
        guarded('flow motion: composer glass seat', installComposerSeat)
        guarded('flow motion: approval morph', installApprovalMorph)
        guarded('flow motion: header glass', installHeaderGlass)
        guarded('flow motion: send transitions', installSendTransitions)
        guarded('flow motion: streaming reveal', installStreamingReveal)
        guarded('flow motion: first token hint', installFirstTokenHint)
        guarded('flow motion: todo panel expand', installTodoPanelMotion)
        guarded('flow motion: composer dock expand', installDockExpandMotion)
        guarded('flow motion: scroll to bottom', installScrollToBottomMotion)
        guarded('flow motion: overlay exits', installExitGhosts)
        guarded('flow motion: surface entrances', installSurfaceMotion)
        // The sampler owns a monitor rAF while enabled; it must not outlive
        // the plugin.
        guarded('flow motion: session switch', installSessionMotion)
        guarded('flow motion: perf', () => () => PERF.shutdown())
        // Field diagnostics: last send timeline + last uncaught error, mirrored
        // into localStorage. Temporary aid, removed once the send path settles.
        guarded('flow motion: diagnostics', installDiagnostics)
        // Effect-owned (cancellable retry + kept disposer) — never bare.
        ctx.effect(() => {
          let frame = 0
          let stopped = false
          let unregister = null
          try {
            unregister = registerSettingsPage(
              ctx,
              () => stopped,
              id => { frame = id },
            )
          } catch { unregister = null }
          return () => {
            stopped = true
            if (frame !== 0) cancelAnimationFrame(frame)
            if (typeof unregister === 'function') unregister()
          }
        }, 'flow motion: settings page')
      },
    }
  },
})
