#!/usr/bin/env node
// v1.2.7 guard rails: disabled diagnostics stay off the send hot path, the
// stage keeps its clamped read-first schedule, and the smoke process no longer
// waits on a leaked 1.2s diagnostics timer. Structure + subprocess timing only;
// real browser/render behaviour is verified outside this package.
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const root = path.join(__dirname, '..')
const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8')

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
assert.ok(source.includes('isReduced(reduce) || !(scale > 0) || !hasAnimate()'), 'waiting hint opening respects reduced motion')
assert.ok(source.includes("document.querySelectorAll('[data-dsm-cta]').forEach(node => { delete node.dataset.dsmCta })"), 'unmount drops CTA bookkeeping')
assert.ok(source.includes("document.querySelectorAll('[data-dsm-draft-scrolls]').forEach(node => node.removeAttribute('data-dsm-draft-scrolls'))"), 'unmount drops draft scrollbar marker')
assert.ok(source.includes('transform var(--dsm-t-spring-tap) var(--dsm-ease-spring-tap)'), 'chevron rotation uses the tap spring')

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
