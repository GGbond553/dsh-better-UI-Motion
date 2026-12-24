#!/usr/bin/env node
// Guard rails: disabled diagnostics stay off the send hot path, the stage
// keeps its clamped read-first schedule, composer glass survives host style
// injection order, and IME confirmation never claims the send timeline.
// Structure + subprocess timing only; real browser/render behaviour is
// verified outside this package.
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const root = path.join(__dirname, '..')
const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
const sourceLf = source.replace(/\r\n/g, '\n')

assert.ok(source.includes("const DIAG_DEBUG_KEY = 'dsh-better-ui-motion.debug'"))
assert.ok(source.includes("try { DIAG.enabled = localStorage.getItem(DIAG_DEBUG_KEY) === '1' }"), 'diagnostics have an explicit opt-in')
assert.ok(source.includes("if (!DIAG.enabled || typeof window === 'undefined') return"), 'diagPush and installer are inert by default')
assert.ok(source.includes('if (DIAG.enabled) diagStartSend()'), 'send sampler is not even called when off')
assert.ok(source.includes('const why = DIAG.enabled ? [] : null'), 'batch diagnostic reasons are not allocated when off')
assert.ok(source.includes('if (why !== null) diagPush(\'batch\''), 'batch logger is skipped when off')
assert.ok(!source.includes('DIAG.timer = 0\n      diagFlush()'), 'boot no longer orphans the throttle timer')
assert.ok(source.includes('diagClearTimer()'), 'disposer clears a pending diagnostic throttle')

const stageStart = source.indexOf('      function stageTick(now) {')
const stageEnd = source.indexOf('      function stagePayOwed(', stageStart)
const stage = source.slice(stageStart, stageEnd)
const reads = stage.indexOf('let measured = null')
const firstFor = stage.indexOf('for (const [element, item] of stage.items)', reads)
const writes = stage.indexOf('for (const [element, item] of stage.items)', firstFor + 1)
assert.ok(reads > 0 && writes > reads, 'stageTick has a separate read prepass')
assert.ok(firstFor < stage.indexOf('measured.set(element, element.scrollHeight)', reads), 'height is read inside the read prepass')
assert.ok(stage.indexOf('measured.set(element, element.scrollHeight)', reads) < writes, 'scrollHeight is read before the write loop')
assert.ok(stage.includes('if (measured !== null && measured.has(element))'), 'write loop consumes cached measurements')
assert.ok(!stage.slice(writes).includes('element.scrollHeight'), 'write loop performs no height read')

assert.ok(source.includes('rowMotion.play(button, [{ scale: 0.92 }, { scale: 1 }]'), 'send CTA uses the engine-owned pop')
assert.ok(source.includes('menuMotion.play(checked,'), 'model check is engine-owned')
assert.ok(source.includes('if (motionOff() || document.documentElement.dataset.dsmModel === \'off\' || isReduced(reduce)) return'), 'model entrance obeys master/model/reduced gates')
assert.ok(source.includes('function watchMenuPanes(menu)') && source.includes('menuObserver.observe(menu, { childList: true, subtree: true })'), 'drilled model panes are observed while the menu is open')
assert.ok(source.includes('if (animatedRows.has(row)) continue') && source.includes('animatedChecks.has(checked)'), 'new model pane rows and the checked icon enter once without replaying old rows')
assert.ok(sourceLf.includes('if (newOpen) {\n          menu.style.transformOrigin'), 'the dropdown card entrance is not replayed when only its pane changes')
assert.ok(source.includes('isReduced(reduce) || !(scale > 0) || !hasAnimate()'), 'waiting hint opening respects reduced motion')
assert.ok(source.includes("document.querySelectorAll('[data-dsm-cta]').forEach(node => { delete node.dataset.dsmCta })"), 'unmount drops CTA bookkeeping')
assert.ok(source.includes("document.querySelectorAll('[data-dsm-draft-scrolls]').forEach(node => node.removeAttribute('data-dsm-draft-scrolls'))"), 'unmount drops draft scrollbar marker')
assert.ok(source.includes('transform var(--dsm-t-spring-tap) var(--dsm-ease-spring-tap)'), 'chevron rotation uses the tap spring')

// Composer glass must survive host stylesheet injection order. The host's card
// class ties [data-composer-card] in specificity and its style tag is injected
// after this immediately-loaded bundle, so every glass layer on the base rule
// (and the fill overrides) must be immune to that later shorthand. Without it
// the unfocused light theme silently falls back to the host's opaque card.
const cardStart = source.indexOf('[data-composer-card] {')
const cardEnd = source.indexOf('\n}', cardStart)
const cardRule = source.slice(cardStart, cardEnd)
for (const declaration of [
  'color-mix(in srgb, var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base)) var(--dsm-glass-alpha, 40%), transparent) !important;',
  'linear-gradient(180deg, rgba(255, 255, 255, 0.07), transparent 22%, rgba(0, 0, 0, 0.10) 100%) !important;',
  '-webkit-backdrop-filter: blur(var(--dsm-blur, 8px)) saturate(var(--dsm-saturate, 130%)) !important;',
  'backdrop-filter: blur(var(--dsm-blur, 8px)) saturate(var(--dsm-saturate, 130%)) !important;',
  '0 30px 80px -30px rgba(0, 0, 0, 0.65) !important;',
]) {
  assert.ok(cardRule.includes(declaration), `composer glass declaration is pinned: ${declaration.slice(0, 48)}…`)
}
assert.ok(source.includes('var(--dsm-glass-alpha-dark, 32%), transparent) !important;'), 'dark composer fill is pinned')
assert.ok(source.includes('calc(var(--dsm-glass-alpha, 40%) + 6%), transparent) !important;'), 'focused composer fill is pinned')

// Keyboard-driven send controllers must not claim an IME candidate-confirming
// Enter; the guard covers isComposing, legacy 229, and WebKit's closing keydown
// that arrives just after compositionend.
assert.ok(source.includes('function createImeGuard()'), 'IME guard exists')
assert.ok(source.includes('if (ime.isIme(event)) return'), 'send controllers consult the IME guard')
assert.ok(source.includes("doc.addEventListener('compositionstart', onStart, true)"), 'compositionstart is watched in capture')
assert.ok(source.includes("doc.addEventListener('compositionend', onEnd, true)"), 'compositionend is watched in capture')
assert.ok(source.includes("doc.addEventListener('focusout', onFocusOut, true)"), 'focusout releases a stale composition')
assert.ok(source.includes('event.isComposing === true') && source.includes('event.keyCode === 229') && source.includes('performance.now() < composingUntil'), 'IME guard covers flags, legacy keyCode and the closing tail')

// Send lift / fast follow-up: the real editor must remain focusable and
// visible to the keyboard path while the glyphs ride the ghost. Hiding it
// with visibility:hidden blurred the contenteditable to BODY and swallowed
// anything typed right after Enter; the host placeholder (a sibling of the
// editor) also showed through beneath the clone.
assert.ok(source.includes('function createSendGhost(panel, cardRect, editorRect, editorStyle)'), 'the send lift has its own disposable controller')
assert.ok(!source.includes("editor.style.visibility = 'hidden'") && !source.includes("editor.style.visibility = 'visible'"), 'the real editor is never hidden or restored with inline visibility')
assert.ok(source.includes("panel.setAttribute('data-dsm-send-ghost', '')") && source.includes("panel.removeAttribute('data-dsm-send-ghost')"), 'the ghost marker is added and cleared on the composer card')
assert.ok(source.includes('-webkit-text-fill-color: transparent !important;') && source.includes('caret-color: transparent !important;'), 'only the real editor glyphs and caret are hidden while the ghost plays')
assert.ok(source.includes('[data-composer-card][data-dsm-send-ghost] [data-composer-placeholder]'), 'the host placeholder is hidden under the ghost')
assert.ok(source.includes("const GHOST_RECLAIM_EVENTS = ['keydown', 'beforeinput', 'compositionstart', 'input', 'pointerdown']"), 'the first follow-up input/composition/pointer reclaims the focused editor')
assert.ok(source.includes('if (pendingBridge !== null || sendCleanup !== null) return'), 'a second gesture cannot replace the active ghost cleanup slot')
{
  const sessionStart = source.indexOf("const unsubscribeSession = transcriptSignal.subscribe(() => {")
  const sessionPin = source.indexOf('releaseComposerPin()', sessionStart)
  assert.ok(sessionStart > 0 && source.slice(sessionStart, sessionPin).includes('if (sendCleanup !== null) sendCleanup()'), 'a session switch ends the old ghost before the pin is released')
}
assert.ok(source.includes('const naturalCard = panel.getBoundingClientRect().height'), 'send collapse measures the whole card in the same unpinned layout')
assert.ok(source.includes('Math.max(portDrop, bridge.base - naturalCard)'), 'spacer and ghost reserve the full card drop, including non-draft rows')
assert.ok(source.includes('const from = Math.max(0, Math.min(drop, bridge.drop))'), 'the spacer continues from what it already reserved before animating to the full drop')
assert.ok(source.includes('if (collapseDropSetter !== null) collapseDropSetter(drop, true)'), 'the ghost follows a card that lost non-draft rows before the collapse starts')

// Disclosure at the tail: the host clamps the scroller when it hides rows in
// the click task, then our rAF restores them for the height WAAPI. The flush
// must anchor the bottom in that same task and keep following the floor only
// for a reader who was already there; any direct gesture releases it.
assert.ok(source.includes('function bottomViewport(target)'), 'disclosure captures whether the reader was at the tail')
assert.ok(source.includes('return scroller.scrollTop >= floor - 2 ? { scroller } : null'), 'only the at-tail case is anchored')
assert.ok(source.includes('function startFloorPin(viewport, duration)'), 'disclosure owns a bounded floor pin')
assert.ok(source.includes('token.release = event => {'), 'reader gesture releases the anchor')
assert.ok(source.includes("document.addEventListener('keydown', token.release, true)"), 'keyboard scrolling releases the anchor')
assert.ok(source.includes("document.removeEventListener('keydown', current.release, true)"), 'keyboard release listener is removed')
for (const gesture of ['wheel', 'touchstart', 'pointerdown']) {
  assert.ok(source.includes(`window.addEventListener('${gesture}', token.release, { passive: true, capture: true })`), `${gesture} capture releases the disclosure anchor even if an inner layer stops propagation`)
  assert.ok(source.includes(`window.removeEventListener('${gesture}', current.release, true)`), `${gesture} listener is removed on settle/dispose`)
}
assert.ok(source.includes('if (pinMs > 0) startFloorPin(pinViewport, pinMs)'), 'pin starts only after a real animation was accepted')
assert.ok(source.includes('inflight.size > 0 && performance.now() < token.until'), 'pin lifetime follows accepted animations with a failsafe deadline')
assert.ok(source.includes('close → open mid-flight'), 'visible row with a live closing animation is recognised as a reversal')
assert.ok(source.includes('change.fromHeight, change.height'), 'reversal retargets from the live animated state to natural geometry')
assert.ok(source.includes('change.fromOpacity, 1'), 'reversal settles from live opacity to fully open')
assert.ok(source.includes("const turnTrigger = target.closest('[data-turn-trigger]')"), 'waking/continue-goal trigger rows join the disclosure timeline')
assert.ok(source.includes('toggle.parentElement !== turnTrigger'), 'only the trigger header button toggles its section, not nested body controls')
assert.ok(source.includes('prepareCardOverlay(turnTrigger, toggle)'), 'closing a trigger preserves its body through a transient overlay')
assert.ok(source.includes('cloned = cloned.children[path[index]]'), 'trigger overlay hides the cloned header button while keeping its flow space')
assert.ok(source.includes("html[data-dsm-lazy-live='on']") && source.includes('[data-dsm-lazy-size]:not([data-dsm-staged])'), 'long live transcripts lazily contain only pre-sized offscreen rows, never a staged row or a brand-new tail row')
assert.ok(source.includes('function syncLiveLazy(live)') && source.includes('function seedLazyIntrinsicSizes()') && source.includes('function clearLazyIntrinsicSizes()'), 'auto lazy rows are gated to long live transcripts, sized before the layer turns on, and removed afterwards')
assert.ok(source.includes("row.style.setProperty('contain-intrinsic-size', `auto ${height}px`)"), 'each lazy row receives its real rendered height as the intrinsic placeholder')
assert.ok(source.includes('if (row && longLive && element.getAttribute(\'data-chat-flow-kind\') !== \'assistant-step\') continue') && source.includes('if (!row && longLive) continue'), 'long-context fast path lets echo/process rows keep natural height while the answer uses Reserve & Lag')
assert.ok(source.includes('const GHOST_LIFT_MS = 380') && source.includes("const GHOST_EASE = 'cubic-bezier(0.42, 0, 1, 1)'"), 'the send lift spans the host commit window on its own compositor clock')
assert.ok(source.includes('[data-dsm-staged][data-dsm-stage-band]') && source.includes("element.removeAttribute('data-dsm-stage-band')"), 'stage fade mask is attached only while the band is painted')
assert.ok(source.includes('function startReserveEntrance(element, total, gap)'), 'assistant row can enter directly through the layout-static reserve path')
{
  const turnContentStart = source.indexOf('const TURN_CONTENT = [')
  const turnContentEnd = source.indexOf('].join', turnContentStart)
  const turnContent = source.slice(turnContentStart, turnContentEnd)
  assert.ok(turnContent.includes('[data-chat-flow-kind="turn-tail"]') && turnContent.includes('[data-chat-call-id]') && turnContent.includes('[data-variant="think"]') && !turnContent.includes('[data-chat-flow-kind="context"]') && !turnContent.includes('[data-step-process]'), 'waiting hint ignores early context rows and the empty process seat, retiring on real think/tool/output rows')
}
assert.ok(source.includes('function beginReserveObservation(element, initialHeight, ownMargin = false)'), 'reserve growth is fed by ResizeObserver border-box records, not scrollHeight polling')
assert.ok(source.includes('function switchRevealToRow(element)') && source.includes('function maybeSwitchRevealToRow(element)'), 'reveal moves from the flow column onto the covering active row')
assert.ok(source.includes("const GLIDE_EASE = 'cubic-bezier(0.22, 0.61, 0.36, 1)'") && source.includes('function cubicBezierEase(') && source.includes("easing: GLIDE_EASE, fill: 'forwards'"), 'reserve/glide reveal is one composited cubic-bezier transform track')
assert.strictEqual((source.match(/function startGlideTrack\(/g) || []).length, 1, 'only one glide track implementation is defined')
assert.ok(!source.includes('glideEasing('), 'the compositor glide path does not reference the removed linear() easing builder')
assert.ok(source.includes('const hintLayoutMotion = { until: 0 }') && source.includes('if (now < hintLayoutMotion.until) return'), 'the hint collapse owns its own host-follow window and is not folded into the reserve track')
assert.ok(source.includes('const duration = 260 * scale') && source.includes('hintLayoutMotion.until = Math.max(hintLayoutMotion.until, performance.now() + duration + 120)'), 'hint collapse eases in/out over 260ms and extends the guard for its full duration')
assert.ok(source.includes('function dropJsGlideForReserve()') && source.includes('if (target === glideBox) dropJsGlideForReserve()'), 'a reserve track drops the JS follower before taking the same distance on transform')
assert.ok(source.includes('if (reserveAnims.size > 0) {') && source.includes("if (longLive && element.hasAttribute('data-submission-echo'))"), 'reserve owns positive scroll steps; the host echo bubble is pre-compensated before its scroll write')
assert.ok(source.includes('const quickCollapse = hasText && (editor.innerText || ') && source.includes('.includes('), 'multi-line drafts on long transcripts take the quick-collapse path')
assert.ok(source.includes('if (!quickCollapse) beginBridge()') && source.includes('if (!quickCollapse) scheduleCollapse(panel)'), 'quick collapse leaves the composer height to the host instead of pinning/animating it')
assert.ok(source.includes('sendLazyBaseline = scrollEl !== null ? scrollEl.scrollHeight : 0') && source.includes('const measured = scrollEl.scrollHeight - sendLazyBaseline'), 'the echo pre-compensation measures the net scrollHeight change after the host collapse')
assert.ok(source.includes("const quickSend = document.documentElement.dataset.dsmSendQuick === 'on'") && source.includes('startRevealTrack(carried + extra)'), 'quick collapse folds late canonical/context row scroll deltas into the carried reveal')
assert.ok(source.includes("if (reserveTail !== null || revealLag > 0.5 || reserveAnims.size > 0) resetGlide()"), 'motion gates cancel active reserve animations')
{
  const resetBody = source.slice(source.indexOf('function resetGlide()'), source.indexOf('function glideStep('))
  assert.ok(resetBody.includes('reserveTarget = null') && resetBody.includes('cancelReserveAnimations()'), 'glide reset detaches the row reveal target and its WAAPI tracks')
}
const flushStart = source.indexOf('      function flush() {', source.indexOf('function applyTurn'))
const flushEnd = source.indexOf('      function queue(', flushStart)
assert.ok(source.slice(flushStart, flushEnd).includes('if (pinMs > 0) startFloorPin(pinViewport, pinMs)'))
const disposeStart = source.indexOf('      function dispose() {', source.indexOf('function animateDetails'))
const disposeEnd = source.indexOf('    /* ================================================================== *', disposeStart)
assert.ok(source.slice(disposeStart, disposeEnd).includes('stopFloorPin()'), 'dispose cancels the disclosure pin')

const started = process.hrtime.bigint()
const smoke = spawnSync(process.execPath, [path.join(root, 'scripts/smoke-apply.cjs')], { cwd: root, encoding: 'utf8', timeout: 5000 })
const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6
assert.strictEqual(smoke.status, 0, smoke.stderr || smoke.stdout)
assert.ok(smoke.stdout.includes('SMOKE_OK effects: 19 disposers: 19'), 'all controllers still install and dispose')
assert.ok(elapsedMs < 650, `smoke exits promptly without the old 1.2s diagnostic tail (was ${elapsedMs.toFixed(1)}ms)`)
console.log(`MOTION_HYGIENE_OK diagnostics: inert reason-arrays: off stage: read-before-write gates: master/model/reduced disclosure: tail-only floor anchor smoke: ${elapsedMs.toFixed(0)}ms`)
