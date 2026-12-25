#!/usr/bin/env node
// Row entrance contract for the natural-layout reveal.
//
// The old controller clamped every live row to zero height and rewrote its
// max-height and margin on every frame. That relaid out the transcript at
// display refresh, and when a second row arrived while a transform track was
// active the new scroll follow was not carried, so the old rows snapped.
//
// The contract now is:
//   1. no live row ever receives a layout write (max-height, height, margin),
//      so the first painted frame already has its final box;
//   2. at the tail the host's followed floor growth becomes additive
//      compositor tracks, one per growth, decaying independently;
//   3. away from the tail only the new row reveals itself with a clip and the
//      column is never translated;
//   4. the flow observer chooses between those two paths before any paint.
//
// Structure is checked here; the real isolated browser run covers timing and
// painted geometry.
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const source = fs.readFileSync(path.join(__dirname, '..', 'client.js'), 'utf8')

// 1. No resurrected inline layout playback.
for (const token of [
  'data-dsm-staged', 'data-dsm-reserve', 'data-dsm-stage-band', '--dsm-stage-fade',
  'function stageTick', 'function beginStage', 'function flushStageQueue',
  'element.style.maxHeight', 'row.style.maxHeight',
]) assert.ok(!source.includes(token), `live rows are never laid out by JS: ${token} still present`)
assert.ok(!/\.style\.maxHeight\s*=(?!=)/.test(source), 'no live controller assigns an inline max-height clamp')

// 2. Tail growth -> additive compositor tracks on the column.
const flow = source.slice(source.indexOf('function canCarryFlowLag()'), source.indexOf('function playLocalReveal('))
assert.ok(flow.includes('function queueFlowLagDelta(delta)'), 'floor growth is queued as a delta')
assert.ok(flow.includes('flowLag.pending += delta') && flow.includes('queueMicrotask(flushFlowLagPending)'), 'one frame batches all growth before starting tracks')
assert.ok(flow.includes("if (!(delta > 0.01) || off() || glideBox === null || !glideBox.isConnected) return"), 'only positive growth from an attached flow becomes a track')
assert.ok(flow.includes("composite: 'add'") && flow.includes("fill: 'none'"), 'the reveal track is additive and leaves no fill behind')
assert.ok(flow.includes("transform: `translateY(${start}px)`") && flow.includes("transform: 'translateY(0px)'"), 'a track starts at its growth distance and settles to rest')
assert.ok(flow.includes('flowLagTracks.add(track)'), 'growth adds a track instead of replacing a running one')
assert.ok(!flow.includes('cancelAnimationFrame'), 'no per-frame JS loop is used for the reveal')
assert.ok(!/\.style\.(maxHeight|height|marginTop|marginBottom)\s*=/.test(flow), 'the reveal path writes only transform animations')
assert.ok(flow.includes('const floor = floorOf(scrollEl)') && flow.includes('const delta = floor - flowLag.floor'), 'the follow distance comes from the actual floor change')
assert.ok(flow.includes('function ensureFlowLagObservers()') && flow.includes('new ResizeObserver(onFlowLagLayout)'), 'flow and viewport sizes are observed, not polled per frame')
assert.ok(flow.includes('if (sendView !== null) return false') && flow.includes('if (!turnActive()) return false') && flow.includes('return hostFollowsTail()'), 'only a live, host-followed tail receives column lag')

// 3. Away from the tail -> in-place clip only, no column translation.
const local = source.slice(source.indexOf('function playLocalReveal(element)'), source.indexOf('const glideLive ='))
assert.ok(local.includes("clipPath: 'inset(0 0 100% 0)'") && local.includes("clipPath: 'inset(0 0 0 0)'"), 'a new row reveals top-to-bottom with clip-path')
assert.ok(local.includes('animation = element.animate('), 'the clip is one WAAPI animation')
assert.ok(local.includes('fill: \'none\'') || local.includes("fill: 'none'"), 'the local reveal leaves no fill behind')
assert.ok(local.includes('if (!localReveals.delete(animation)) return') && local.includes('animation.cancel()'), 'the local reveal retires and cancels on both finish and cancel')
assert.ok(!/\.style\.(maxHeight|height|marginTop|marginBottom|translate)\s*=/.test(local), 'the local reveal leaves layout and the column alone')

// 4. Flow observer chooses exactly one reveal owner.
const observer = source.slice(source.indexOf('function handleFlowRecords(records)'), source.indexOf('function bindCard()'))
assert.ok(observer.includes('const lagCarriesRows = canCarryFlowLag() && scrollEl !== null && floorOf(scrollEl) > 0.5'), 'the observer samples the tail-lag choice before paint')
assert.ok(observer.includes('if (lagCarriesRows) continue') && observer.includes('playLocalReveal(target)'), 'at the tail the column owns reveal; otherwise only the new element clips in')
assert.ok(!/\.style\.(maxHeight|height|marginTop|marginBottom)\s*=/.test(observer), 'the committing observer writes no row layout')
assert.ok(observer.includes("rowMotion.enter(item, {") && observer.includes("translate: fromRight ? '6px 0' : '-6px 0'"), 'rows keep only their horizontal compositor settle')
assert.ok(observer.includes('if (bridge !== null && bridge.landed) payUnstagedBridgeNow()'), 'the send reservation is paid once the natural-height row lands')

console.log('ROW_STAGE_OK layout: natural-only clip: 320ms additive: 380ms column: followed-tail-only')
