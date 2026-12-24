// Send-time viewport contract.
//
// Sending from above the tail used to teleport the reader to the bottom: the
// host answers "a message was sent" with `scroller.scrollTop = floor`, and the
// default profile takes that path for every send. The plugin offers the next
// write to a shim and either glides to the floor on the back-to-bottom curve
// (`smooth`) or refuses to move at all (`keep`).
//
// Asserts, against the real controller driven by a controlled clock:
//   1. `smooth` refuses the instant jump and eases into the floor instead;
//   2. `keep` refuses it and leaves the viewport where it was;
//   3. the claim never outlives the send (the shim is removed, so the
//      back-to-bottom button keeps working afterwards);
//   4. a send from the tail is not claimed at all.
//
// Not a browser. It proves the interception and the arithmetic, not pixels.
const assert = require('node:assert')

/* --- a controlled clock and frame queue ---------------------------------- */

let clock = 5000
const frameQueue = new Map()
let frameSeq = 1

function requestFrame (fn) {
  const id = frameSeq++
  frameQueue.set(id, fn)
  return id
}

function cancelFrame (id) { frameQueue.delete(id) }

function frame (dt = 16) {
  clock += dt
  const due = [...frameQueue.values()]
  frameQueue.clear()
  for (const fn of due) fn(clock)
}

const performanceShim = { now: () => clock }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/* --- element shim, with a real scrollTop accessor ------------------------ */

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
    this.firstChild = null
    this.previousElementSibling = null
    this.nextElementSibling = null
    this.childElementCount = 0
    this.children = []
    this.dataset = {}
    this.style = makeStyle()
    this.classList = { add () {}, remove () {} }
    this._attributes = new Map()
    this._scrollHeight = 0
    this._clientHeight = 0
    this._height = 0
    this._marginTop = '0px'
    this._overflowY = 'visible'
    this._top = 0
  }

  get scrollHeight () { return this._scrollHeight }
  set scrollHeight (value) { this._scrollHeight = value }
  get clientHeight () { return this._clientHeight }
  set clientHeight (value) { this._clientHeight = value }

  setAttribute (k, v) { this._attributes.set(k, String(v ?? '')) }
  removeAttribute (k) { this._attributes.delete(k) }
  getAttribute (k) { return this._attributes.has(k) ? this._attributes.get(k) : null }
  hasAttribute (k) { return this._attributes.has(k) }
  matches (selector) { return /data-chat-flow-kind/.test(selector) && this.hasAttribute('data-chat-flow-kind') }
  closest (selector) {
    if (/contenteditable/.test(selector)) return this.isContentEditable ? this : null
    return /data-conversation-scroll/.test(selector) ? scroller : null
  }
  contains (node) {
    if (node === this) return true
    for (const child of this.children) if (child === node || child.contains?.(node)) return true
    return false
  }
  querySelector (selector) {
    if (/data-composer-seat/.test(selector)) return seat
    if (/contenteditable/.test(selector)) return editor
    return null
  }
  querySelectorAll () { return [] }
  getBoundingClientRect () {
    return { top: 0, left: 0, width: 600, height: this._height, bottom: this._height, right: 600 }
  }
  getClientRects () { return [] }
  getAnimations () { return [] }
  animate () { return { cancel () {}, onfinish: null, oncancel: null, playState: 'finished' } }
  append (child) { this.children.push(child); child.parentElement = this }
  appendChild (child) { this.children.push(child); child.parentElement = this; return child }
  insertBefore (child) { this.children.push(child); child.parentElement = this; return child }
  remove () {
    const parent = this.parentElement
    if (parent !== null && Array.isArray(parent.children)) {
      const index = parent.children.indexOf(this)
      if (index >= 0) parent.children.splice(index, 1)
    }
    this.parentElement = null
  }
  addEventListener () {}
  removeEventListener () {}
  cloneNode () { return new FakeElement(this.tagName) }
  focus () {}
}

// The client keeps its own handle on the prototype accessor: without one it
// refuses to install the shim at all, which is also the honest behaviour on a
// platform without it.
Object.defineProperty(FakeElement.prototype, 'scrollTop', {
  configurable: true,
  get () { return this._top },
  set (value) { this._top = value },
})

/* --- the conversation surface -------------------------------------------- */

const scroller = new FakeElement('div')
scroller.setAttribute('data-conversation-scroll', '')
scroller._clientHeight = 640
scroller._scrollHeight = 2400
scroller._top = 1760

const flow = new FakeElement('div')
flow.setAttribute('data-slot', 'conversation.chat.flow')
flow.parentElement = scroller

const seat = new FakeElement('div')
seat.setAttribute('data-composer-seat', '')
seat.parentElement = scroller

const content = new FakeElement('div')
content.setAttribute('data-conversation-content', '')
content.setAttribute('data-conversation-session', 'A')

const streaming = new FakeElement('div')
streaming.setAttribute('data-streaming', '')

const port = new FakeElement('div')
port._overflowY = 'auto'
port._height = 64

const editor = new FakeElement('div')
editor.setAttribute('contenteditable', 'true')
editor.isContentEditable = true
editor._height = 24
editor.parentElement = port
port.children.push(editor)

const panel = new FakeElement('div')
panel.setAttribute('data-composer-card', '')
panel._height = 64
panel.children.push(port)
port.parentElement = panel

const documentElement = new FakeElement('html')
const body = new FakeElement('body')
const head = new FakeElement('head')

const listeners = new Map()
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
    if (text.includes('data-composer-card')) return panel
    if (text.includes('conversation.chat.flow')) return flow
    if (text.includes('data-conversation-scroll')) return scroller
    if (text.includes('data-conversation-content')) return content
    if (text.includes('data-streaming')) return streaming
    return null
  },
  querySelectorAll: () => [],
  addEventListener (type, fn) {
    if (!listeners.has(type)) listeners.set(type, [])
    listeners.get(type).push(fn)
  },
  removeEventListener (type, fn) {
    const list = listeners.get(type)
    if (list === undefined) return
    const index = list.indexOf(fn)
    if (index >= 0) list.splice(index, 1)
  },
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
    overflowY: element?._overflowY ?? 'visible',
    position: 'static',
    backgroundImage: 'none',
    paddingTop: '0px',
    paddingBottom: '0px',
    borderTopWidth: '0px',
    borderBottomWidth: '0px',
    marginTop: element?._marginTop ?? '0px',
    maxHeight: 'none',
    borderRadius: '12px',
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
  ResizeObserver: class { observe () {} disconnect () {} },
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

const FLOOR = 2400 - 640
const hasShim = () => Object.prototype.hasOwnProperty.call(scroller, 'scrollTop')
const spacerCount = () => seat.children.filter(node => node.hasAttribute('data-dsm-send-spacer')).length
const overlayCount = () => body.children.filter(node => node.hasAttribute('data-dsm-send-overlay')).length
const ghostActive = () => panel.getAttribute('data-dsm-send-ghost') !== null

/** The flow observer the send controller binds, so rows can be delivered. */
const flowObserver = observers.find(observer => observer.target === documentElement
  && observer.options && observer.options.childList === true && observer.options.subtree === true)

/** Deliver one user row to the observer, as a host commit would. */
function deliverUserRow () {
  const row = new FakeElement('div')
  row.setAttribute('data-chat-flow-kind', 'user')
  row._height = 98
  row._marginTop = '12px'
  row.contains = () => true
  flow.children.push(row)
  row.parentElement = flow
  flowObserver.cb(
    [{ type: 'childList', target: flow, addedNodes: [row], removedNodes: [], nextSibling: null, previousSibling: null }],
    flowObserver,
  )
  return row
}

/** Dispatch one keyboard gesture to every document-capture listener. */
function pressKey (init) {
  const event = {
    type: 'keydown',
    key: 'Enter',
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    keyCode: 13,
    which: 13,
    target: editor,
    defaultPrevented: false,
    preventDefault () { this.defaultPrevented = true },
    ...init,
  }
  const handlers = listeners.get('keydown') ?? []
  assert.ok(handlers.length > 0, 'the send controller listens for keydown')
  for (const handler of handlers) handler(event)
  return event
}

/** IME composition events reach every document-capture listener. */
function dispatchComposition (type) {
  const handlers = listeners.get(type) ?? []
  assert.ok(handlers.length >= 2, `composition guard listens for ${type}`)
  for (const handler of handlers) handler({ type, target: editor })
}

/** Moving focus out closes a composition the engine never ended cleanly. */
function dispatchFocusOut () {
  const handlers = listeners.get('focusout') ?? []
  assert.ok(handlers.length >= 2, 'composition guard releases on focusout')
  for (const handler of handlers) handler({ type: 'focusout', target: editor })
}

/** Enter in the composer: the gesture the send controller hooks. */
async function send () {
  // The fake WAAPI never fires `finish`; retire any previous ghost the way a
  // real user's next input does before starting the next send.
  if (ghostActive()) {
    for (const handler of listeners.get('beforeinput') ?? []) handler({ type: 'beforeinput', target: editor })
  }
  editor.textContent = 'hello'
  pressKey({})
  // The host empties the draft in the same commit.
  editor.textContent = ''
  await sleep(0)
}

async function main () {
  assert.strictEqual(FLOOR, 1760)

  /* --- IME candidate-confirming Enter must never own the send timeline -- */

  const sendIdle = label => {
    assert.notStrictEqual(editor.style.visibility, 'hidden', `${label}: the send ghost did not hide the editor`)
    assert.strictEqual(spacerCount(), 0, `${label}: no collapse reservation was inserted`)
    assert.strictEqual(hasShim(), false, `${label}: no viewport claim was installed`)
    assert.strictEqual(overlayCount(), 0, `${label}: no upward send ghost was appended`)
  }
  editor.textContent = 'name'
  dispatchComposition('compositionstart')
  // 1. The candidate list is open; Enter is the IME's keydown.
  pressKey({ isComposing: true, keyCode: 229, which: 229 })
  await sleep(0)
  sendIdle('during composition')
  // 2. WebKit/Safari ordering: compositionend first, then the closing Enter
  //    with isComposing=false and keyCode=13. The short tail still owns it.
  dispatchComposition('compositionend')
  pressKey({ isComposing: false, keyCode: 13, which: 13 })
  await sleep(0)
  sendIdle('closing Enter after compositionend')
  // 3. Legacy keyCode 229 with no composition events at all.
  clock += 11
  pressKey({ isComposing: false, keyCode: 229, which: 229 })
  await sleep(0)
  sendIdle('legacy keyCode 229')
  // 4. A replaced/unmounted editor may never deliver compositionend; losing
  //    focus must not leave the guard latched for the rest of the session.
  dispatchComposition('compositionstart')
  dispatchFocusOut()
  clock += 11
  // 5. A bare Enter shortly afterwards is a real send again. (This is the
  //    same tail duration the host keymap uses, so animation and submit agree.)

  /* --- 0. a send that starts at the tail ends at the tail -------------- */

  assert.strictEqual(scroller.scrollTop, FLOOR, 'starting parked at the tail')
  documentElement.dataset.dsmSendScroll = 'instant'
  await send()
  assert.strictEqual(hasShim(), false, 'the instant mode claims nothing')
  // Two scheduling frames start the collapse and release its pin.
  for (let i = 0; i < 6; i += 1) frame()
  // The host's own follow fell short: the viewport is short of the tail when
  // the row lands, which is how the bubble ended up behind the composer.
  scroller.scrollTop = 1000
  deliverUserRow()
  await sleep(260)
  assert.ok(scroller.scrollTop < FLOOR - 1, 'the row landed with the viewport still short')
  for (let i = 0; i < 40; i += 1) frame()
  assert.strictEqual(scroller.scrollTop, FLOOR, 'the send puts the viewport back on the tail')

  /* --- 1. smooth: refused, then eased ---------------------------------- */

  // The previous send paid its spacer back out of the seat; the shim's
  // insertBefore cannot detach it, so count from a clean seat.
  seat.children.length = 0
  scroller.scrollTop = 400
  documentElement.dataset.dsmSendScroll = 'smooth'
  await send()
  assert.strictEqual(hasShim(), true, 'the send claims the scroll property')
  assert.strictEqual(ghostActive(), true, 'and the send ghost is playing')
  assert.notStrictEqual(editor.style.visibility, 'hidden', 'the real editor stays focusable for fast follow-up typing')
  assert.strictEqual(spacerCount(), 1, 'and the collapse reservation went in')

  // The host's follow, verbatim.
  scroller.scrollTop = FLOOR
  assert.strictEqual(scroller.scrollTop, 400, 'the instant jump is refused')

  const samples = [scroller.scrollTop]
  for (let i = 0; i < 32; i += 1) {
    frame()
    samples.push(scroller.scrollTop)
  }
  assert.ok(samples[1] > 400 && samples[1] < 420, `the first step is a glide step, not a jump (${samples[1]})`)
  for (let i = 1; i < samples.length; i += 1) {
    assert.ok(samples[i] >= samples[i - 1], 'the viewport only moves toward the tail')
  }
  assert.strictEqual(samples.at(-1), FLOOR, 'it lands exactly on the floor')
  assert.strictEqual(hasShim(), false, 'the claim is released when the glide lands')

  /* --- 2. keep: refused, and nothing moves ----------------------------- */

  scroller.scrollTop = 300
  documentElement.dataset.dsmSendScroll = 'keep'
  await send()
  assert.strictEqual(hasShim(), true, 'the send claims the scroll property')
  scroller.scrollTop = FLOOR
  assert.strictEqual(scroller.scrollTop, 300, 'the jump is refused')
  for (let i = 0; i < 6; i += 1) frame()
  assert.strictEqual(scroller.scrollTop, 300, 'and nothing moves afterwards')

  // The invisible nudge is what tells the host the scroll was not its own; it
  // is one pixel, and it comes back.
  await sleep(260)
  assert.strictEqual(Math.abs(scroller.scrollTop - 301) <= 1, true, 'the nudge is one pixel')
  await sleep(900)
  assert.strictEqual(scroller.scrollTop, 300, 'the pixel is returned')

  // The claim expires on its own, without a write from the host.
  await sleep(700)
  assert.strictEqual(hasShim(), false, 'the claim expires by itself')

  // And with it gone, the host can scroll again: this is the back-to-bottom
  // button's path, and a shim nobody removed would have made it a no-op.
  scroller.scrollTop = FLOOR
  assert.strictEqual(scroller.scrollTop, FLOOR, 'the viewport is free again')

  /* --- 2b. motion off: smooth falls back to the host's jump ------------- */

  scroller.scrollTop = 400
  documentElement.dataset.dsmSendScroll = 'smooth'
  documentElement.dataset.dsmMotion = 'off'
  await send()
  assert.strictEqual(hasShim(), false, 'with motion off the smooth mode claims nothing')
  scroller.scrollTop = FLOOR
  assert.strictEqual(scroller.scrollTop, FLOOR, 'the host jump is untouched while motion is off')
  documentElement.dataset.dsmMotion = 'on'

  /* --- 3. a send from the tail is not claimed -------------------------- */

  documentElement.dataset.dsmSendScroll = 'smooth'
  await send()
  assert.strictEqual(hasShim(), false, 'nothing to own when the reader is at the floor')

  /* --- 4. the IME tail expires; a later real Enter still animates ------- */

  if (ghostActive()) {
    for (const handler of listeners.get('beforeinput') ?? []) handler({ type: 'beforeinput', target: editor })
  }
  editor.textContent = 'name'
  pressKey({ isComposing: false, keyCode: 13, which: 13 })
  await sleep(0)
  assert.strictEqual(overlayCount(), 1, 'a real Enter after the IME window plays exactly one send ghost')
  assert.strictEqual(ghostActive(), true, 'and marks the live editor while the ghost plays')
  assert.strictEqual(editor.style.visibility, undefined, 'without removing the live editor from keyboard focus')
  const spacersWhileGhost = spacerCount()
  assert.ok(spacersWhileGhost >= 1, 'the collapse reservation is in the seat with the ghost')

  /* --- 5. typing reclaims the ghost without disturbing the collapse ---- */

  const reclaim = (type, init = {}) => {
    const event = { type, target: editor, key: undefined, ...init }
    for (const handler of listeners.get(type) ?? []) handler(event)
  }
  reclaim('keydown', { key: 'Shift', shiftKey: true })
  assert.strictEqual(ghostActive(), true, 'a bare modifier does not cancel the lift')
  reclaim('beforeinput', { inputType: 'insertText', data: 'n' })
  assert.strictEqual(ghostActive(), false, 'the first typed character reclaims the field')
  assert.strictEqual(overlayCount(), 0, 'the ghost clone is removed in the same task')
  assert.strictEqual(editor.style.visibility, undefined, 'the real editor was never hidden')
  assert.strictEqual(spacerCount(), spacersWhileGhost, 'the collapse reservation keeps running under the new draft')

  // The visible placeholder is hidden by CSS only while the ghost marker is
  // present; the marker is gone above, so a second send can mark it again.
  editor.textContent = 'second'
  for (const handler of listeners.get('beforeinput') ?? []) handler({ type: 'beforeinput', target: editor })
  pressKey({})
  await sleep(0)
  assert.strictEqual(ghostActive(), true, 'a second send arms its own ghost')
  reclaim('keydown', { key: 'Escape' })
  assert.strictEqual(ghostActive(), false, 'Escape also hands the editor back immediately')

  /* --- teardown -------------------------------------------------------- */

  for (const dispose of disposers) dispose()
  assert.strictEqual(hasShim(), false, 'the disposer leaves no shim behind')
  console.log('SEND_VIEW_OK smooth-first:', samples[1].toFixed(1), 'smooth-landed:', samples.at(-1),
    'keep-from: 300', 'floor:', FLOOR)
  process.exit(0)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
