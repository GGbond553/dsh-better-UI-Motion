// Transcript-switch timing contract.
//
// Runs the client module against a controllable shim and asserts the promise
// the whole layer depends on: a conversation switch is detected and its
// entrance is started INSIDE the MutationObserver callback that committed it —
// before the browser could paint the new transcript — and a switch that is
// discovered later is dropped instead of replayed.
//
// Not a browser. It proves ordering and state, not pixels.
const assert = require('node:assert')

/* --- style / element shims ------------------------------------------------ */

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
    getAnimations () { return [] },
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

/* --- the transcript container the module looks up ------------------------- */

const ROW_SELECTOR = '[data-chat-flow-kind], [data-chat-flow-key], [data-chat-node-key], [data-chat-anchor-key]'

const transcript = {
  el: null,
  rows: false,
  /** Every animation started on the transcript container. */
  played: [],
}

function makeTranscript () {
  const el = makeElement('div')
  el.setAttribute('data-conversation-content', '')
  el.querySelector = selector => (transcript.rows && selector === ROW_SELECTOR ? makeElement('div') : null)
  el.animate = (keyframes, options) => {
    transcript.played.push({ keyframes, options })
    return { cancel () {}, onfinish: null, oncancel: null, playState: 'running' }
  }
  return el
}

transcript.el = makeTranscript()

/* --- document / window ---------------------------------------------------- */

const CONVERSATION = '[data-conversation-content]'

const documentElement = makeElement('html')
const body = makeElement('body')
const head = makeElement('head')

const document = {
  documentElement,
  body,
  head,
  activeElement: null,
  hidden: false,
  createElement: tag => makeElement(tag),
  getElementById: () => null,
  querySelector: selector => (String(selector).startsWith(CONVERSATION) ? transcript.el : null),
  querySelectorAll: () => [],
  addEventListener () {},
  removeEventListener () {},
}

const observers = []
let rafSeq = 0

const window = {
  document,
  __ModuleLoader__: { load (def) { this.def = def } },
  matchMedia: () => ({ matches: false, addEventListener () {}, removeEventListener () {} }),
  requestAnimationFrame: fn => { const id = setTimeout(() => fn(Date.now()), 0); id.unref?.(); return id },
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
    display: 'block',
    animationName: 'none',
    getPropertyValue: () => '',
  }),
  localStorage: { getItem: () => null, setItem () {} },
  performance: { now: () => Date.now() },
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
  document,
}

FakeElement.prototype.matches = function () { return false }
FakeElement.prototype.closest = function () { return null }
FakeElement.prototype.querySelector = function () { return null }
FakeElement.prototype.querySelectorAll = function () { return [] }

global.Element = FakeElement
global.window = window
global.document = document
global.matchMedia = window.matchMedia
global.requestAnimationFrame = window.requestAnimationFrame
global.cancelAnimationFrame = window.cancelAnimationFrame
global.getComputedStyle = window.getComputedStyle
global.localStorage = window.localStorage
global.MutationObserver = window.MutationObserver
global.ResizeObserver = window.ResizeObserver
global.performance = window.performance
global.queueMicrotask = queueMicrotask

require('../client.js')

const def = window.__ModuleLoader__.def
assert.ok(def && def.id === 'dsh-better-ui-motion', 'module registered')

const effects = []
const disposers = []
const ctx = {
  effect (fn) {
    effects.push(fn)
    const result = fn()
    if (typeof result === 'function') disposers.push(result)
    return () => {}
  },
  on () { return () => {} },
  slots: undefined,
}

const api = def.factory(() => { throw new Error('react is unavailable in the shim') })
api.apply(ctx)

/* --- the observer under test ---------------------------------------------- */

const sessionWatcher = observers.find(observer => Array.isArray(observer.options?.attributeFilter)
  && observer.options.attributeFilter.includes('data-conversation-session')
  && observer.target === documentElement)
assert.ok(sessionWatcher, 'session watcher observes the document for data-conversation-session')

/** Deliver one mutation batch, exactly as the browser would after a commit. */
function commit () {
  if (sessionWatcher.dead) throw new Error('session watcher was disconnected')
  sessionWatcher.cb([{ type: 'childList', target: body, addedNodes: [], removedNodes: [] }], sessionWatcher)
}

function session (id) {
  if (id === null) transcript.el.removeAttribute('data-conversation-session')
  else transcript.el.setAttribute('data-conversation-session', id)
}

function playedCount () { return transcript.played.length }

const nextTask = () => new Promise(resolve => setImmediate(resolve))

async function main () {
/* --- 1. page load is the baseline, not a switch --------------------------- */

session('A')
transcript.rows = true
commit()
assert.equal(playedCount(), 0, 'the first observation of a transcript must not animate')

/* --- 2. a switch is announced in the committing callback ------------------ */

// The rows of the new conversation are not in yet: the entrance is owed.
session('B')
transcript.rows = false
commit()
assert.equal(playedCount(), 0, 'nothing to animate before the rows arrive')

// The commit that brings the rows plays the entrance immediately.
transcript.rows = true
commit()
assert.equal(playedCount(), 1, 'the entrance must start in the callback that added the rows')
assert.deepEqual(transcript.played[0].keyframes, [{ translate: '0 10px' }, { translate: '0 0' }],
  'the switch entrance is a translate-only slide')
assert.equal(transcript.played[0].options.fill, 'none', 'the slide leaves nothing behind')

/* --- 3. the same switch never plays twice -------------------------------- */

commit()
assert.equal(playedCount(), 1, 'a follow-up batch must not replay the switch')

/* --- 4. a switch whose rows are in the same commit plays at once --------- */

session('C')
commit()
assert.equal(playedCount(), 2, 'a switch that already carries its rows plays in the same callback')

/* --- 5. a switch whose rows land a task later starts WITH those rows ----- */

// History that is still being fetched: the container switches first and the
// rows arrive in a later commit. Waiting for them is correct — the entrance
// must start in the callback that adds them, never on a later frame.
session('D')
transcript.rows = false
commit()
assert.equal(playedCount(), 2, 'an empty transcript is not animated')
await nextTask()
await nextTask()
assert.equal(playedCount(), 2, 'the entrance waits for its rows instead of firing alone')
transcript.rows = true
commit()
assert.equal(playedCount(), 3, 'the entrance starts in the callback that adds the rows')

/* --- 6. hero <-> session is not a switch --------------------------------- */

// Session screen -> new conversation: the container loses its session id and
// its rows. The send path owns the first message, not this controller.
session(null)
transcript.rows = false
commit()
assert.equal(playedCount(), 3, 'leaving a session for the new-conversation screen must not animate')

// New conversation -> first message: the session id appears with the rows.
session('E')
transcript.rows = true
commit()
assert.equal(playedCount(), 3, 'the first message of a new conversation must not animate the transcript')

/* --- 7. an unrelated mutation never animates ----------------------------- */

session('F')
commit()
assert.equal(playedCount(), 4, 'a real switch after all of that still plays')

commit()
commit()
assert.equal(playedCount(), 4, 'streaming batches after the switch stay silent')

/* --- teardown ------------------------------------------------------------- */

for (const dispose of disposers) dispose()
assert.ok(sessionWatcher.dead, 'the disposer disconnects the session watcher')

console.log('SESSION_SWITCH_OK plays:', playedCount())
process.exit(0)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
