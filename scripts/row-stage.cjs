// Row entrance contract.
//
// The complaint this pins down: a message sent from the composer appeared with
// its top edge already showing (~10px) and then grew — a cut, not an entrance.
// The cause is a row the host commits EMPTY and fills a commit later, which is
// exactly the user bubble: the row was given an invented 12px target, grew its
// empty box to it, and the bubble landed inside that box already 12px tall.
//
// Asserts, on the real stage code driven by a controllable clock:
//   1. an empty row is clamped to zero and stays there;
//   2. when the content lands, the first painted frame is still zero and the
//      next frames move a pixel or two, never a slice;
//   3. the growth is monotonic and ends on the content height.
//
// Not a browser. It proves arithmetic and ordering, not pixels.
const assert = require('node:assert')

/* --- a controlled clock and frame queue ---------------------------------- */

let clock = 1000
const frameQueue = new Map()
let frameSeq = 1

function requestFrame (fn) {
  const id = frameSeq++
  frameQueue.set(id, fn)
  return id
}

function cancelFrame (id) {
  frameQueue.delete(id)
}

/** Run exactly one animation frame at `dt` ms after the previous one. */
function frame (dt = 16) {
  clock += dt
  const due = [...frameQueue.values()]
  frameQueue.clear()
  for (const fn of due) fn(clock)
}

const performanceShim = { now: () => clock }

/* --- element shim -------------------------------------------------------- */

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

class FakeElement {
  constructor (tag = 'div') {
    this.tagName = tag.toUpperCase()
    this.nodeType = 1
    this.isConnected = true
    this.parentElement = null
    this.previousElementSibling = null
    this.nextElementSibling = null
    this.childElementCount = 0
    this.children = []
    this.dataset = {}
    this.style = makeStyle()
    this.classList = { add () {}, remove () {} }
    this._attributes = new Map()
    this.scrollHeight = 0
    this.clientHeight = 0
    this.scrollTop = 0
    this.offsetHeight = 0
    this._height = 0
    this._marginTop = '0px'
  }

  setAttribute (k, v) { this._attributes.set(k, String(v ?? '')) }
  removeAttribute (k) { this._attributes.delete(k) }
  getAttribute (k) { return this._attributes.has(k) ? this._attributes.get(k) : null }
  hasAttribute (k) { return this._attributes.has(k) }
  matches (selector) {
    return /data-chat-flow-kind/.test(selector) && this.hasAttribute('data-chat-flow-kind')
  }
  closest (selector) {
    if (/data-dsm-staged/.test(selector)) return this.hasAttribute('data-dsm-staged') ? this : null
    if (/data-conversation-scroll/.test(selector)) return scroller
    return null
  }
  contains (node) {
    if (node === this) return true
    for (const child of this.children) if (child === node || child.contains?.(node)) return true
    return false
  }
  querySelector () { return null }
  querySelectorAll () { return [] }
  getBoundingClientRect () {
    return { top: 0, left: 0, width: 500, height: this._height, bottom: this._height, right: 500 }
  }
  getClientRects () { return [] }
  getAnimations () { return [] }
  animate () { return { cancel () {}, onfinish: null, oncancel: null, playState: 'finished' } }
  append (child) { this.children.push(child); child.parentElement = this }
  appendChild (child) { this.children.push(child); child.parentElement = this; return child }
  insertBefore (child) { this.children.push(child); child.parentElement = this; return child }
  remove () {}
  addEventListener () {}
  removeEventListener () {}
  cloneNode () { return new FakeElement(this.tagName) }
  focus () {}
}

/* --- the conversation surface -------------------------------------------- */

const scroller = new FakeElement('div')
scroller.setAttribute('data-conversation-scroll', '')
scroller.clientHeight = 640
scroller.scrollHeight = 2400

const flow = new FakeElement('div')
flow.setAttribute('data-slot', 'conversation.chat.flow')
flow.parentElement = scroller

const content = new FakeElement('div')
content.setAttribute('data-conversation-content', '')
content.setAttribute('data-conversation-session', 'A')

/** The live-turn marker the stage reads through `turnActive()`. */
let streaming = new FakeElement('div')
streaming.setAttribute('data-streaming', '')

const documentElement = new FakeElement('html')
const body = new FakeElement('body')
const head = new FakeElement('head')

const observers = []

const document = {
  documentElement,
  body,
  head,
  activeElement: null,
  hidden: false,
  createElement: tag => new FakeElement(tag),
  getElementById: () => null,
  querySelector (selector) {
    const text = String(selector)
    if (text.includes('conversation.chat.flow')) return flow
    if (text.includes('data-conversation-scroll')) return scroller
    if (text.includes('data-conversation-content')) return content
    if (text.includes('data-streaming')) return streaming
    return null
  },
  querySelectorAll: () => [],
  addEventListener () {},
  removeEventListener () {},
}

const window = {
  document,
  __ModuleLoader__: { load (def) { this.def = def } },
  matchMedia: () => ({ matches: false, addEventListener () {}, removeEventListener () {} }),
  requestAnimationFrame: requestFrame,
  cancelAnimationFrame: cancelFrame,
  setTimeout, clearTimeout, setInterval, clearInterval,
  getComputedStyle: element => ({
    boxSizing: 'border-box',
    overflowY: 'visible',
    position: 'static',
    backgroundImage: 'none',
    paddingTop: '0px',
    paddingBottom: '0px',
    borderTopWidth: '0px',
    borderBottomWidth: '0px',
    marginTop: element?._marginTop ?? '0px',
    maxHeight: 'none',
    borderRadius: '0px',
    display: 'block',
    animationName: 'none',
    getPropertyValue: () => '',
  }),
  localStorage: { getItem: () => null, setItem () {} },
  performance: performanceShim,
  MutationObserver: class {
    constructor (cb) { this.cb = cb; observers.push(this) }
    observe (target, options) { this.target = target; this.options = options }
    disconnect () { this.dead = true }
  },
  ResizeObserver: class {
    constructor (cb) { this.cb = cb }
    observe () {}
    disconnect () {}
  },
}

global.Element = FakeElement
global.window = window
global.document = document
global.matchMedia = window.matchMedia
global.requestAnimationFrame = requestFrame
global.cancelAnimationFrame = cancelFrame
global.getComputedStyle = window.getComputedStyle
global.localStorage = window.localStorage
global.MutationObserver = window.MutationObserver
global.ResizeObserver = window.ResizeObserver
global.performance = performanceShim
global.queueMicrotask = queueMicrotask

require('../client.js')
const def = window.__ModuleLoader__.def
assert.ok(def && def.id === 'dsh-better-ui-motion', 'module registered')

const disposers = []
const ctx = {
  effect (fn) {
    const dispose = fn()
    if (typeof dispose === 'function') disposers.push(dispose)
    return () => {}
  },
  on () { return () => {} },
  slots: undefined,
}

const api = def.factory(() => { throw new Error('react is unavailable in the shim') })
api.apply(ctx)

/* --- the flow observer the stage listens on ------------------------------ */

const flowObserver = observers.find(observer => observer.target === documentElement
  && observer.options?.childList === true && observer.options?.subtree === true)
assert.ok(flowObserver !== undefined, 'the stage observes the document root for structural childList mutations')
const initialCharObserver = observers.find(observer => observer.target === documentElement
  && observer.options?.characterData === true && observer.options?.subtree === true)
assert.strictEqual(initialCharObserver, undefined, 'the characterData observer is opened only when a legacy row clamps')

/** Deliver one mutation batch, as the browser would after a commit. */
function commitTo (target, added) {
  flowObserver.cb(
    [{ type: 'childList', target, addedNodes: added, removedNodes: [], nextSibling: null, previousSibling: null }],
    flowObserver,
  )
}

/** A flow row: `height` is what it currently occupies, `content` what it holds. */
function makeRow (height, marginTop = '4px') {
  const row = new FakeElement('div')
  row.setAttribute('data-chat-flow-kind', 'user')
  row._height = height
  row.scrollHeight = height
  row._marginTop = marginTop
  flow.children.push(row)
  row.parentElement = flow
  return row
}

const maxHeightOf = row => row.style.maxHeight
const staged = row => row.hasAttribute('data-dsm-staged')

/* --- 1. an empty row is clamped, and stays clamped ----------------------- */

const row = makeRow(0, '0px')
commitTo(flow, [row])
assert.ok(observers.some(observer => observer.target === documentElement
  && observer.options?.characterData === true && observer.options?.subtree === true),
  'staging a clamped row opens the temporary characterData observer')

assert.strictEqual(staged(row), true, 'the row is staged in the committing callback')
assert.strictEqual(maxHeightOf(row), '0px', 'the clamp lands before the first paint')

// The frame that follows must not invent a height for a row with no content.
frame()
assert.strictEqual(maxHeightOf(row), '0px', 'an empty row does not grow to a placeholder height')

// A few more frames: nothing changes while there is nothing to reveal.
for (let i = 0; i < 5; i += 1) frame()
assert.strictEqual(maxHeightOf(row), '0px', 'still clamped after 80ms of no content')

/* --- 2. the content lands: the entrance starts from zero ----------------- */

// The host fills the row in a later commit; the row now measures 38px.
row._height = 38
row.scrollHeight = 38
row._marginTop = '12px'
commitTo(row, [new FakeElement('span')])

frame()
const first = Number.parseFloat(maxHeightOf(row))
assert.strictEqual(first, 0, 'the first frame with content still paints zero height')

const heights = []
for (let i = 0; i < 24; i += 1) {
  frame()
  const value = Number.parseFloat(maxHeightOf(row) ?? '0')
  if (Number.isFinite(value)) heights.push(value)
}

assert.ok(heights[0] <= 2, `the second frame is a sliver, not a slice (got ${heights[0]}px)`)
assert.ok(heights[1] <= 4, `still accelerating (got ${heights[1]}px)`)
for (let i = 1; i < heights.length; i += 1) {
  assert.ok(heights[i] >= heights[i - 1], 'the box never shrinks while it grows')
}
assert.strictEqual(heights.at(-1), 38, 'it lands exactly on the content height')

// The gap above the row is a separate vertical contribution: it must be eased
// on the same pass, not applied at full value in the first frame.
const margins = []
const marginRow = makeRow(0, '0px')
commitTo(flow, [marginRow])
frame()
assert.strictEqual(maxHeightOf(marginRow), '0px')
marginRow._height = 30
marginRow.scrollHeight = 30
marginRow._marginTop = '12px'
commitTo(marginRow, [new FakeElement('span')])
frame()
const marginFirst = Number.parseFloat(marginRow.style.marginTop ?? '0')
for (let i = 0; i < 10; i += 1) {
  frame()
  margins.push(Number.parseFloat(marginRow.style.marginTop ?? '0'))
}
assert.ok(marginFirst <= 2, `the flow gap starts at zero too (got ${marginFirst}px)`)
assert.ok(margins.at(-1) <= 12.5, 'and reaches its natural value')

/* --- teardown ------------------------------------------------------------ */

for (const dispose of disposers) dispose()
console.log('ROW_STAGE_OK first:', first, 'sliver:', heights[0], 'landed:', heights.at(-1),
  'gap:', marginFirst, '->', margins.at(-1))
process.exit(0)
