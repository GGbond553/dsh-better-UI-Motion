#!/usr/bin/env node
// v1.2.7 pure-math checks. These execute the real springEasing() source from
// client.js in a VM and a reference evaluation of the shipped follower law.
// They are analytic/model checks, NOT browser frame-rate measurements.
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const source = fs.readFileSync(path.join(__dirname, '..', 'client.js'), 'utf8')
const start = source.indexOf('    function springEasing(')
const end = source.indexOf('\n    const SPRING_TAP =', start)
assert.ok(start > 0 && end > start, 'springEasing source is present')
const extracted = source.slice(start, end)
const sandbox = { Math }
vm.createContext(sandbox)
vm.runInContext(`${extracted}\nthis.springEasing = springEasing`, sandbox)
const springEasing = sandbox.springEasing

function inspectSpring (name, stiffness, damping, expectedMs, expectedOvershoot) {
  const spring = springEasing(stiffness, damping, 1)
  assert.ok(spring.timing.startsWith('linear(0 0%,'), `${name}: starts at rest, zero progress`)
  assert.ok(spring.timing.endsWith(', 1 100%)'), `${name}: settles exactly on its target`)
  const values = [...spring.timing.matchAll(/(?:linear\(|, )(-?[0-9.]+) [0-9.]+%/g)].map(m => Number(m[1]))
  assert.strictEqual(values.length, 49, `${name}: 48 sampled intervals`)
  assert.strictEqual(values[0], 0)
  assert.strictEqual(values.at(-1), 1)
  const peak = Math.max(...values)
  assert.ok(peak > 1, `${name}: visibly overshoots`)
  assert.ok(Math.abs((peak - 1) - expectedOvershoot) < 0.002, `${name}: peak matches the analytic damping ratio`)
  assert.ok(values.some(v => v < 1 && v > 0.95), `${name}: contains an undershoot after the peak`)
  assert.strictEqual(spring.millis, expectedMs, `${name}: settle envelope duration`)
  const zeta = damping / (2 * Math.sqrt(stiffness))
  assert.ok(Math.abs(spring.zeta - zeta) < 1e-12)
  assert.ok(spring.timing.length < 1500, `${name}: compact CSS token`)
  return { name, millis: spring.millis, zeta: +zeta.toFixed(4), sampledPeak: +peak.toFixed(4) }
}

const tap = inspectSpring('tap', 420, 32, 430, 0.0197)
const pop = inspectSpring('pop', 420, 24, 580, 0.1034)
assert.ok(source.includes('const SPRING_TAP = springEasing(420, 32, 1)'))
assert.ok(source.includes('const SPRING_POP = springEasing(420, 24, 1)'))
assert.ok(source.includes("linear(0, 1)"), 'capability probe uses the same linear() syntax')
assert.ok(source.includes('--dsm-press-duration: var(--dsm-t-1)'), 'active press uses the quick curve')
assert.ok(source.includes('scale var(--dsm-press-duration) var(--dsm-press-ease)'), 'release uses the spring token')
assert.ok(!/\{ opacity: 0, scale: 0\.35 \}/.test(source), 'overshooting spring is not shared with opacity')

// Critically damped follower: x=(x0+(v0+w*x0)t)e^(-wt), w=2/tau.
const tauMs = 90
const omega = 2000 / tauMs // rad/s
assert.ok(source.includes('const GLIDE_OMEGA = 2000 / GLIDE_TAU'))
assert.ok(source.includes('glideOffset = (x0 + momentum * seconds) * envelope'))
assert.ok(source.includes('glideVelocity = (v0 - GLIDE_OMEGA * momentum * seconds) * envelope'))
assert.ok(source.includes('if (px === glidePx) return'))
const step = (state, dtMs, add = 0) => {
  state.x += add
  const t = dtMs / 1000
  const momentum = state.v + omega * state.x
  const envelope = Math.exp(-omega * t)
  const x = (state.x + momentum * t) * envelope
  const v = (state.v - omega * momentum * t) * envelope
  state.x = x
  state.v = v
  return state
}

const single = { x: 20, v: 0 }
let peakSpeed = 0
let firstVelocity = null
let elapsed = 0
let meanLag = 0
let previous = single.x
while (single.x >= 0.6 && elapsed < 1000) {
  step(single, 1000 / 60)
  if (firstVelocity === null) firstVelocity = single.v
  peakSpeed = Math.min(peakSpeed, single.v)
  assert.ok(single.x <= previous + 1e-9, 'single step never overshoots below zero')
  // Trapezoidal area of the sampled trajectory; the tiny remaining tail is
  // below 0.03 px·ms and the 3% budget covers finite-step discretisation.
  meanLag += (previous + single.x) / 2 * (1000 / 60)
  previous = single.x
  elapsed += 1000 / 60
}
assert.ok(firstVelocity < 0 && Math.abs(firstVelocity) < Math.abs(peakSpeed), 'velocity starts from rest, not peak speed')
assert.ok(Math.abs(omega * 20 / Math.E - Math.abs(peakSpeed)) < 5, 'peak around omega*x0/e')
assert.ok(Math.abs(meanLag - 20 * tauMs) / (20 * tauMs) < 0.03, 'same mean area as the first-order lag')
assert.ok(elapsed > 230 && elapsed < 270, 'settles to 0.6px around 250ms')

// Stacked steps: add displacement every 50ms, velocity stays continuous.
const stream = { x: 0, v: 0 }
const samples = []
const speeds = []
for (let frame = 0; frame < 360; frame++) {
  if (frame < 240 && frame % 3 === 0) stream.x += 20
  step(stream, 1000 / 60)
  // Leave the first five events to settle, then measure a window while the
  // synthetic host is still producing jumps every three frames.
  if (frame >= 60 && frame < 240) { samples.push(stream.x); speeds.push(-stream.v) }
}
const mean = samples.reduce((a, b) => a + b, 0) / samples.length
const speedMean = speeds.reduce((a, b) => a + b, 0) / speeds.length
// Ripple compares the analytic follower's continuous velocity state (px/s);
// finite differences across host jumps would count the host's input as motion.
const roughness = (Math.max(...speeds) - Math.min(...speeds)) / speedMean
assert.ok(mean > 28 && mean < 38, 'steady visual lag stays in the same range as before')
assert.ok(speedMean > 0 && roughness < 0.16, 'steady velocity ripple is bounded (model ~0.146)')
assert.ok(Math.abs(meanLag - 1800) / 1800 < 0.02, 'single-step area matches tau=90ms reference')
console.log(`MOTION_PHYSICS_OK tap: ${tap.millis}ms peak ${tap.sampledPeak} pop: ${pop.millis}ms peak ${pop.sampledPeak} | follower: settle ${elapsed.toFixed(1)}ms peakSpeed ${Math.abs(peakSpeed).toFixed(1)}px/s area ${meanLag.toFixed(1)}px·ms steadyLag ${mean.toFixed(2)}px velocityRipple ${roughness.toFixed(3)}`)
