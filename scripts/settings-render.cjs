// Settings page contract.
//
// The settings contribution is React, so the two DOM shims in this folder
// cannot see it. This one renders it with a minimal React stand-in and asserts
// the shape of the page the reader actually gets: switches instead of
// checkboxes, a disclosure instead of a checkbox for the advanced block, the
// stored state reaching both the controls and the root data attributes the
// runtime controllers read.
//
// Not a browser. It proves structure and state, not pixels.
const assert = require('node:assert')

/* --- a React stand-in: elements, positional state, effects that run ------ */

let stateIndex = 0
let stateOverrides = {}
/** The value a setter was asked to move to, so a click can be followed. */
let pendingState = null
const effects = []

const React = {
  createElement (type, props, ...children) {
    return { type, props: props === null || props === undefined ? {} : props, children }
  },
  useState (initial) {
    const index = stateIndex++
    const value = index in stateOverrides
      ? stateOverrides[index]
      : (typeof initial === 'function' ? initial() : initial)
    return [value, next => {
      if (index === 1) pendingState = typeof next === 'function' ? next(value) : next
    }]
  },
  useEffect (fn) {
    effects.push(fn)
  },
  useRef (value) {
    return { current: value }
  },
}

/** Depth-first walk over a rendered tree, flattening arrays of children. */
function each (node, visit) {
  if (node === null || node === undefined || node === false || node === true) return
  if (Array.isArray(node)) {
    for (const child of node) each(child, visit)
    return
  }
  if (typeof node !== 'object') return
  visit(node)
  for (const child of node.children) each(child, visit)
}

function findAll (tree, predicate) {
  const found = []
  each(tree, node => { if (predicate(node)) found.push(node) })
  return found
}

/** The concatenated text of a node's descendants. */
function textOf (node) {
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (node === null || node === undefined || node === false) return ''
  if (Array.isArray(node)) return node.map(textOf).join('')
  return node.children.map(textOf).join('')
}

/* --- DOM shim ------------------------------------------------------------ */

function makeStyle () {
  const map = new Map()
  return {
    setProperty (k, v) { map.set(k, String(v)) },
    removeProperty (k) { map.delete(k) },
    getPropertyValue (k) { return map.get(k) ?? '' },
    get cssText () { return [...map].map(([k, v]) => `${k}:${v}`).join(';') },
    set cssText (v) { map.clear() },
  }
}

function makeElement (tag = 'div') {
  const attributes = new Map()
  const el = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    isConnected: true,
    parentElement: null,
    previousElementSibling: null,
    childElementCount: 0,
    children: [],
    dataset: {},
    style: makeStyle(),
    classList: { add () {}, remove () {} },
    setAttribute (k, v) { attributes.set(k, String(v ?? '')) },
    removeAttribute (k) { attributes.delete(k) },
    getAttribute (k) { return attributes.has(k) ? attributes.get(k) : null },
    hasAttribute (k) { return attributes.has(k) },
    matches () { return false },
    closest () { return null },
    contains () { return false },
    querySelector () { return null },
    querySelectorAll () { return [] },
    getBoundingClientRect () { return { top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 } },
    getClientRects () { return [] },
    scrollHeight: 0,
    clientHeight: 0,
    scrollTop: 0,
    offsetHeight: 0,
    animate () { return { cancel () {}, onfinish: null, oncancel: null, playState: 'finished' } },
    append () {},
    appendChild (child) { el.children.push(child); child.parentElement = el; return child },
    insertBefore (child) { el.children.push(child); child.parentElement = el; return child },
    remove () {},
    addEventListener () {},
    removeEventListener () {},
    cloneNode () { return makeElement(tag) },
    focus () {},
  }
  return el
}

class FakeElement {}
FakeElement.prototype.animate = function () {
  return { cancel () {}, onfinish: null, oncancel: null, playState: 'finished' }
}
// `rawScrollTop` in the client reads Element.prototype's accessor; the real
// accessor is required, so the shim keeps it here rather than on document.
Object.defineProperty(FakeElement.prototype, 'scrollTop', {
  configurable: true,
  get () { return this._top ?? 0 },
  set (value) { this._top = value },
})

const documentElement = makeElement('html')
const stored = new Map()
let loads = 0

const localStorage = {
  getItem (key) {
    loads += 1
    return stored.has(key) ? stored.get(key) : null
  },
  setItem (key, value) { stored.set(key, String(value)) },
}

const document = {
  documentElement,
  body: makeElement('body'),
  head: makeElement('head'),
  activeElement: null,
  createElement: tag => makeElement(tag),
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener () {},
  removeEventListener () {},
}

const window = {
  document,
  __ModuleLoader__: { load (def) { this.def = def } },
  matchMedia: () => ({ matches: false, addEventListener () {}, removeEventListener () {} }),
  requestAnimationFrame: fn => { const id = setTimeout(() => fn(performance.now()), 0); id.unref?.(); return id },
  cancelAnimationFrame: id => clearTimeout(id),
  setTimeout, clearTimeout, setInterval, clearInterval,
  getComputedStyle: () => ({
    boxSizing: 'border-box',
    overflowY: 'visible',
    position: 'static',
    backgroundImage: 'none',
    paddingTop: '0px',
    paddingBottom: '0px',
    borderTopWidth: '0px',
    borderBottomWidth: '0px',
    marginTop: '0px',
    maxHeight: 'none',
    borderRadius: '0px',
    getPropertyValue: () => '',
  }),
  localStorage,
  performance: { now: () => Date.now() },
  MutationObserver: class { observe () {} disconnect () {} },
  ResizeObserver: class { observe () {} disconnect () {} },
}
window.document = document

global.Element = FakeElement
global.window = window
global.document = document
global.matchMedia = window.matchMedia
global.requestAnimationFrame = window.requestAnimationFrame
global.cancelAnimationFrame = window.cancelAnimationFrame
global.getComputedStyle = window.getComputedStyle
global.localStorage = localStorage
global.MutationObserver = window.MutationObserver
global.ResizeObserver = window.ResizeObserver
global.performance = window.performance

require('../client.js')
const def = window.__ModuleLoader__.def
assert.ok(def && def.id === 'dsh-better-ui-motion', 'module registered')
const api = def.factory(name => {
  if (name === 'react') return React
  throw new Error(`unexpected module ${name}`)
})

let Section = null
const disposers = []
const ctx = {
  effect (fn) {
    const dispose = fn()
    if (typeof dispose === 'function') disposers.push(dispose)
    return () => {}
  },
  on () { return () => {} },
  slots: {
    inject (name, run) { assert.strictEqual(name, 'settings.section', 'injects the settings section'); return run() },
    register (entry, component) {
      assert.strictEqual(entry.name, 'settings.section')
      assert.strictEqual(entry.id, 'dsh-better-ui-motion')
      assert.strictEqual(entry.label, '动效&UI', 'the sidebar entry is the product name')
      Section = component
      return () => {}
    },
  },
}

api.apply(ctx)
assert.ok(Section !== null, 'settings section registered')

/**
 * Expand function components, the way React would.
 *
 * The stand-in's `createElement` only builds a description, so every component
 * below the root has to be invoked here — once, in tree order, which is also
 * the order the positional `useState` stand-in expects.
 */
function expand (node) {
  if (node === null || node === undefined || node === false || node === true) return null
  if (Array.isArray(node)) return node.map(expand).filter(child => child !== null)
  if (typeof node !== 'object') return node
  if (typeof node.type === 'function') return expand(node.type(node.props))
  return { type: node.type, props: node.props, children: expand(node.children) }
}

/**
 * Render once with a fresh effect + state pass.
 *
 * Hook order: 0 is the locale revision in `useSettingsText`, 1 is the settings
 * object, 2 is the advanced disclosure. Overrides are positional for that
 * reason — there is no component instance to set state on.
 */
function render (overrides = {}) {
  stateIndex = 0
  stateOverrides = overrides
  effects.length = 0
  const tree = expand(Section({}))
  const snapshot = effects.slice()
  for (const run of snapshot) {
    const cleanup = run()
    assert.ok(cleanup === undefined || typeof cleanup === 'function', 'effects return cleanups')
  }
  return tree
}

const isButton = node => node.type === 'button'
const switches = tree => findAll(tree, node => node.props.role === 'switch')
const byText = (tree, text) => findAll(tree, node => isButton(node) && textOf(node) === text)[0]

/* --- 1. the shipped defaults -------------------------------------------- */

let tree = render()

assert.strictEqual(findAll(tree, node => node.type === 'input' && node.props.type === 'checkbox').length, 0,
  'no checkboxes remain')
assert.deepStrictEqual(
  findAll(tree, node => node.type === 'input').map(node => node.props.type),
  ['range', 'range', 'range'],
  'only the three sliders are native inputs',
)
assert.strictEqual(findAll(tree, node => node.type === 'label').length, 0, 'rows are not <label> wrappers')

const h2 = findAll(tree, node => node.type === 'h2')[0]
assert.strictEqual(textOf(h2), '动效&UI', 'the page title is the product name')

// Motion, chat, disclosures, overlays, model, glass, lazy rows.
const all = switches(tree)
assert.strictEqual(all.length, 7, 'one switch per boolean setting')
for (const node of all) {
  assert.strictEqual(node.type, 'button', 'a switch is a real button')
  assert.strictEqual(typeof node.props.onClick, 'function', 'a switch is clickable')
  assert.strictEqual(typeof node.props['aria-label'], 'string', 'a switch has a name')
}
assert.deepStrictEqual(all.map(node => node.props['aria-checked']),
  ['true', 'true', 'true', 'true', 'true', 'true', 'false'],
  'every default is on except the experimental lazy rows')

// The advanced block is a disclosure, closed, and its panel is a grid row.
const advanced = findAll(tree, node => node.props['aria-expanded'] !== undefined)[0]
assert.ok(advanced !== undefined, 'advanced is a disclosure')
assert.strictEqual(advanced.type, 'button')
assert.strictEqual(advanced.props['aria-expanded'], 'false')
assert.strictEqual(findAll(tree, node => node.props['aria-expanded'] === 'false').length, 1, 'one disclosure')
const panel = findAll(tree, node => node.props.style !== undefined && node.props.style.gridTemplateRows !== undefined)[0]
assert.ok(panel !== undefined, 'the advanced panel is a grid row')
assert.strictEqual(panel.props.style.gridTemplateRows, '0fr', 'closed: zero of one fraction')
const panelBody = panel.children[0]
assert.strictEqual(panelBody.props.inert, '', 'closed: content is inert')
assert.strictEqual(panelBody.props.style.minHeight, 0, 'the row can shrink to zero')
assert.strictEqual(panelBody.props.style.overflow, 'hidden')

// The chevron points down when closed and up when open.
const chevron = findAll(advanced, node => node.props.style !== undefined
  && typeof node.props.style.transform === 'string' && node.props.style.transform.includes('rotate'))[0]
assert.ok(chevron !== undefined, 'the disclosure has a chevron')
assert.ok(chevron.props.style.transform.includes('rotate(45deg)'), 'closed chevron points down')

// Send-scroll choice: three states, `smooth` by default.
const sendRow = findAll(tree, node => textOf(node) === '发送时视口')[0]
assert.ok(sendRow !== undefined, 'the send-viewport row exists')
const sendButtons = findAll(tree, node => node.props['aria-pressed'] !== undefined
  && ['平滑滑到底部', '保持当前位置', '直接到底部'].includes(textOf(node)))
assert.deepStrictEqual(sendButtons.map(node => [textOf(node), node.props['aria-pressed']]), [
  ['平滑滑到底部', 'true'],
  ['保持当前位置', 'false'],
  ['直接到底部', 'false'],
])
assert.strictEqual(documentElement.dataset.dsmSendScroll, 'smooth', 'the root attribute is published')
assert.strictEqual(documentElement.dataset.dsmMotion, 'on')
assert.strictEqual(loads > 0, true, 'the page read the stored settings')

/* --- 2. stored state, advanced open ------------------------------------- */

stored.set('dsh-better-ui-motion.settings.v1', JSON.stringify({
  motion: 'off', sendScroll: 'keep', scale: 9, blur: 1, alpha: 500, sheen: 'nonsense',
}))
tree = render({ 2: true })

const motionSwitch = findAll(tree, node => node.props['aria-label'] === '动效总开关')[0]
assert.ok(motionSwitch !== undefined)
assert.strictEqual(motionSwitch.props['aria-checked'], 'false', 'a stored off is off')
assert.strictEqual(documentElement.dataset.dsmMotion, 'off')

const openPanel = findAll(tree, node => node.props.style !== undefined
  && node.props.style.gridTemplateRows !== undefined)[0]
assert.strictEqual(openPanel.props.style.gridTemplateRows, '1fr', 'open: one fraction')
assert.strictEqual(openPanel.children[0].props.inert, undefined, 'open: content is reachable')
const openChevron = findAll(tree, node => node.props.style !== undefined
  && typeof node.props.style.transform === 'string' && node.props.style.transform.includes('rotate(225deg)'))[0]
assert.ok(openChevron !== undefined, 'open chevron points up')

const kept = byText(tree, '保持当前位置')
assert.ok(kept !== undefined)
assert.strictEqual(kept.props['aria-pressed'], 'true', 'the stored choice is the pressed one')
assert.strictEqual(documentElement.dataset.dsmSendScroll, 'keep')

// Everything out of range is clamped, not propagated.
const sliderValues = findAll(tree, node => node.type === 'input' && node.props.type === 'range')
  .map(node => node.props.value)
assert.deepStrictEqual(sliderValues, [1.5, 4, 80], 'scale, blur and alpha are clamped')
const sheenPressed = findAll(tree, node => node.props['aria-pressed'] !== undefined)
  .map(node => textOf(node))
assert.ok(sheenPressed.includes('聚焦时'), 'an unknown sheen falls back to focus')

/* --- 3. a switch toggles by click --------------------------------------- */

stored.clear()
const liveTree = render()
const master = switches(liveTree)[0]
assert.strictEqual(master.props['aria-checked'], 'true')
pendingState = null
master.props.onClick()
assert.ok(pendingState !== null, 'the switch asks for a new state')
assert.strictEqual(pendingState.motion, 'off', 'and asks for the toggled value')
const afterToggle = render({ 1: pendingState })
assert.strictEqual(switches(afterToggle)[0].props['aria-checked'], 'false', 'the switch reflects it')
assert.strictEqual(documentElement.dataset.dsmMotion, 'off')

// A segment button writes its own value, and nothing else.
const treeC = render()
const keepButton = findAll(treeC, node => node.props['aria-pressed'] !== undefined
  && textOf(node) === '保持当前位置')[0]
pendingState = null
keepButton.props.onClick()
assert.strictEqual(pendingState.sendScroll, 'keep')
const afterSegment = render({ 1: pendingState })
assert.strictEqual(documentElement.dataset.dsmSendScroll, 'keep')
assert.strictEqual(findAll(afterSegment, node => node.props['aria-pressed'] !== undefined
  && textOf(node) === '保持当前位置')[0].props['aria-pressed'], 'true')

const published = {
  motion: documentElement.dataset.dsmMotion,
  sendScroll: documentElement.dataset.dsmSendScroll,
}
for (const dispose of disposers) dispose()

console.log('SETTINGS_OK switches:', all.length, 'advanced:', advanced.props['aria-expanded'],
  'motion:', published.motion, 'sendScroll:', published.sendScroll)
// The client's own timers (the 1s session watch) would keep this shim alive.
process.exit(0)
