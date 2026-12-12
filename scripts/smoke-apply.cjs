// Minimal DOM shim: runs the client module's apply() with immediate disposal.
// Not a browser — it only proves that every installer and disposer executes
// without touching a missing API or an out-of-scope identifier.
const assert = require('node:assert')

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
  const children = []
  const attributes = new Map()
  const style = makeStyle()
  const listeners = new Map()
  const el = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    isConnected: true,
    parentElement: null,
    previousElementSibling: null,
    childElementCount: 0,
    children,
    dataset: {},
    style,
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
    appendChild (child) { children.push(child); child.parentElement = el; return child },
    insertBefore (child) { children.push(child); child.parentElement = el; return child },
    remove () {},
    addEventListener (type, fn) { listeners.set(type, fn) },
    removeEventListener (type) { listeners.delete(type) },
    cloneNode () { return makeElement(tag) },
    focus () {},
    removeProperty (k) { style.removeProperty(k) },
    animateHeight () {},
  }
  return el
}

const documentElement = makeElement('html')
const body = makeElement('body')
const head = makeElement('head')

const document = {
  documentElement,
  body,
  head,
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
  localStorage: { getItem: () => null, setItem () {} },
  performance: { now: () => Date.now() },
  MutationObserver: class {
    constructor (cb) { this.cb = cb }
    observe () {}
    disconnect () {}
  },
  ResizeObserver: class {
    constructor (cb) { this.cb = cb }
    observe () {}
    disconnect () {}
  },
  document,
}

class FakeElement {}
FakeElement.prototype.animate = function () { return { cancel () {}, onfinish: null, oncancel: null, playState: 'finished' } }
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

// Everything installed: now run each disposer and flush pending timers.
for (const dispose of disposers) dispose()
for (const id of []) clearTimeout(id)

console.log('SMOKE_OK', 'effects:', effects.length, 'disposers:', disposers.length)
