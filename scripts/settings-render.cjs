// Settings page contract.
//
// The settings contribution is React, so the two DOM shims in this folder
// cannot see it. This one renders it with a minimal React stand-in and asserts
// the shape of the page the reader actually gets: switches instead of
// checkboxes, a disclosure instead of a checkbox for the advanced block, the
// stored state reaching both the controls and the root data attributes /
// custom properties the runtime controllers read, dependent controls going
// disabled, and the write path surviving unmount and cross-window changes.
//
// Not a browser. It proves structure and state, not pixels.
const assert = require('node:assert')

/* --- a React stand-in: elements, positional state, effects that run ------ */

let stateIndex = 0
let stateOverrides = {}
/** The value a setter was asked to move to, so a click can be followed. */
let pendingState = null
const effects = []
let lastCleanups = []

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
    get cssText () { return [...map].map(([k, v]) => k + ':' + v).join(';') },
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
// rawScrollTop in the client reads Element.prototype's accessor; the real
// accessor is required, so the shim keeps it here rather than on document.
Object.defineProperty(FakeElement.prototype, 'scrollTop', {
  configurable: true,
  get () { return this._top ?? 0 },
  set (value) { this._top = value },
})

const documentElement = makeElement('html')
const stored = new Map()
let loads = 0
const KEY = 'dsh-better-ui-motion.settings.v1'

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

const windowListeners = new Map()
function fireWindow (type, event) {
  for (const fn of [...(windowListeners.get(type) ?? [])]) fn(event)
}

const window = {
  document,
  __ModuleLoader__: { load (def) { this.def = def } },
  matchMedia: () => ({ matches: false, addEventListener () {}, removeEventListener () {} }),
  requestAnimationFrame: fn => { const id = setTimeout(() => fn(performance.now()), 0); id.unref?.(); return id },
  cancelAnimationFrame: id => clearTimeout(id),
  setTimeout, clearTimeout, setInterval, clearInterval,
  addEventListener (type, fn) {
    if (!windowListeners.has(type)) windowListeners.set(type, [])
    windowListeners.get(type).push(fn)
  },
  removeEventListener (type, fn) {
    const list = windowListeners.get(type)
    if (list === undefined) return
    const index = list.indexOf(fn)
    if (index >= 0) list.splice(index, 1)
  },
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
  throw new Error('unexpected module ' + name)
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
 * The stand-in's createElement only builds a description, so every component
 * below the root has to be invoked here — once, in tree order, which is also
 * the order the positional useState stand-in expects.
 */
function expand (node) {
  if (node === null || node === undefined || node === false || node === true) return null
  if (Array.isArray(node)) return node.map(expand).filter(child => child !== null)
  if (typeof node !== 'object') return node
  if (typeof node.type === 'function') return expand(node.type(node.props))
  return { type: node.type, props: node.props, children: expand(node.children) }
}

const DEFAULTS = {
  motion: 'on', scale: 1, chat: 'on', follow: 'on', disclosures: 'on', overlays: 'on',
  model: 'on', glass: 'on', blur: 8, alpha: 40, saturate: 130, sheen: 'focus',
  lazyRows: 'off', sendScroll: 'smooth',
}

/**
 * Render once with a fresh effect + state pass.
 *
 * Hook order: 0 is the locale revision in useSettingsText, 1 is the settings
 * object, 2 is the advanced disclosure. Overrides are positional for that
 * reason — there is no component instance to set state on.
 */
function render (overrides = {}) {
  stateIndex = 0
  stateOverrides = overrides
  effects.length = 0
  const tree = expand(Section({}))
  const snapshot = effects.slice()
  const cleanups = []
  for (const run of snapshot) {
    const cleanup = run()
    assert.ok(cleanup === undefined || typeof cleanup === 'function', 'effects return cleanups')
    if (typeof cleanup === 'function') cleanups.push(cleanup)
  }
  lastCleanups = cleanups
  return tree
}

/** Run the cleanups React would run when the settings page unmounts. */
function unmount () {
  const cleanups = lastCleanups
  lastCleanups = []
  for (const cleanup of cleanups) cleanup()
}

const isButton = node => node.type === 'button'
const switches = tree => findAll(tree, node => node.props.role === 'switch')
const byText = (tree, text) => findAll(tree, node => isButton(node) && textOf(node) === text)[0]
const ranges = tree => findAll(tree, node => node.type === 'input' && node.props.type === 'range')
const rangeByLabel = (tree, label) => ranges(tree).find(node => node.props['aria-label'] === label)
const buttonByLabel = (tree, label) => findAll(tree, node => node.props['aria-label'] === label)[0]
const switchByLabel = (tree, label) => switches(tree).find(node => node.props['aria-label'] === label)

/* --- 1. the shipped defaults -------------------------------------------- */

let tree = render()

assert.strictEqual(findAll(tree, node => node.type === 'input' && node.props.type === 'checkbox').length, 0,
  'no checkboxes remain')
assert.deepStrictEqual(
  findAll(tree, node => node.type === 'input').map(node => node.props.type),
  ['range', 'range', 'range', 'range'],
  'only four sliders are native inputs: scale, blur, opacity and saturation',
)
assert.strictEqual(findAll(tree, node => node.type === 'label').length, 0, 'rows are not <label> wrappers')

const h2 = findAll(tree, node => node.type === 'h2')[0]
assert.strictEqual(textOf(h2), '动效&UI', 'the page title is the product name')

// Motion, chat, follow, disclosures, overlays, model, glass, lazy rows.
const all = switches(tree)
assert.strictEqual(all.length, 8, 'one switch per boolean setting')
for (const node of all) {
  assert.strictEqual(node.type, 'button', 'a switch is a real button')
  assert.strictEqual(typeof node.props.onClick, 'function', 'a switch is clickable')
  assert.strictEqual(typeof node.props['aria-label'], 'string', 'a switch has a name')
}
assert.deepStrictEqual(all.map(node => node.props['aria-checked']),
  ['true', 'true', 'true', 'true', 'true', 'true', 'true', 'false'],
  'every default is on except the experimental lazy rows')
assert.deepStrictEqual(all.map(node => node.props.disabled), all.map(() => false),
  'nothing is disabled at the defaults')

// Slider order, ranges, defaults and readable value text.
assert.deepStrictEqual(ranges(tree).map(node => node.props['aria-label']),
  ['动效强度', '玻璃模糊', '玻璃透明度', '玻璃饱和度'])
assert.deepStrictEqual(ranges(tree).map(node => [node.props.min, node.props.max, node.props.step, node.props.value]),
  [[0.25, 2, 0.05, 1], [4, 24, 1, 8], [20, 80, 2, 40], [100, 200, 5, 130]],
  'scale 0.25–2×, blur 4–24px, opacity 20–80%, saturation 100–200%')
assert.deepStrictEqual(ranges(tree).map(node => node.props['aria-valuetext']),
  ['1×', '8px', '40%', '130%'], 'each slider announces its value with a unit')

// Root tokens published for the runtime: the new ones included.
assert.strictEqual(documentElement.dataset.dsmMotion, 'on')
assert.strictEqual(documentElement.dataset.dsmFollow, 'on', 'smooth follow is published')
assert.strictEqual(documentElement.dataset.dsmSendScroll, 'smooth')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '130%', 'glass saturation token is published')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-scale'), '1')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-blur'), '8px')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-glass-alpha'), '40%')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-glass-alpha-dark'), '32%')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-bubble-fill'), '70%', 'question bubbles default to a denser 70% fill')
assert.strictEqual(loads > 0, true, 'the page read the stored settings')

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

// Group headings make the advanced block scannable.
const groupTitles = findAll(panelBody, node => node.props.role === 'presentation').map(textOf)
assert.deepStrictEqual(groupTitles, ['动效分区', '玻璃外观', '实验功能'], 'advanced groups')

// The chevron points down when closed and up when open.
const chevron = findAll(advanced, node => node.props.style !== undefined
  && typeof node.props.style.transform === 'string' && node.props.style.transform.includes('rotate'))[0]
assert.ok(chevron !== undefined, 'the disclosure has a chevron')
assert.ok(chevron.props.style.transform.includes('rotate(45deg)'), 'closed chevron points down')

// Send-scroll choice: three states, smooth by default.
const sendRow = findAll(tree, node => textOf(node) === '发送时视口')[0]
assert.ok(sendRow !== undefined, 'the send-viewport row exists')
const sendButtons = findAll(tree, node => node.props['aria-pressed'] !== undefined
  && ['平滑滑到底部', '保持当前位置', '直接到底部'].includes(textOf(node)))
assert.deepStrictEqual(sendButtons.map(node => [textOf(node), node.props['aria-pressed']]), [
  ['平滑滑到底部', 'true'],
  ['保持当前位置', 'false'],
  ['直接到底部', 'false'],
])
const sendGroup = findAll(tree, node => node.props.role === 'group' && node.props['aria-label'] === '发送时视口')[0]
assert.ok(sendGroup !== undefined, 'segment options are grouped under their label')

/* --- 2. stored state, advanced open ------------------------------------- */

stored.set(KEY, JSON.stringify({
  motion: 'off', sendScroll: 'keep', scale: 9, blur: 1, alpha: 500, sheen: 'nonsense',
}))
tree = render({ 2: true })

const motionSwitch = switchByLabel(tree, '动效总开关')
assert.ok(motionSwitch !== undefined)
assert.strictEqual(motionSwitch.props['aria-checked'], 'false', 'a stored off is off')
assert.strictEqual(documentElement.dataset.dsmMotion, 'off')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-scale'), '0', 'motion off zeroes the scale token')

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

// Everything out of range is clamped to the control's range and step.
const sliderValues = ranges(tree).map(node => node.props.value)
assert.deepStrictEqual(sliderValues, [2, 4, 80, 130], 'scale, blur and alpha are clamped; saturation falls back')
const sheenPressed = findAll(tree, node => node.props['aria-pressed'] !== undefined)
  .map(node => textOf(node))
assert.ok(sheenPressed.includes('聚焦时'), 'an unknown sheen falls back to focus')

// Motion off: controls that only make sense while animating are disabled,
// the stored values stay visible, and glass controls keep working.
assert.strictEqual(rangeByLabel(tree, '动效强度').props.disabled, true, 'scale is unavailable while motion is off')
for (const label of ['对话区动效', '输出时平滑跟随', '折叠高度动画', '菜单、对话框与提示动画', '模型切换器动画']) {
  assert.strictEqual(switchByLabel(tree, label).props.disabled, true, label + ' is dimmed while motion is off')
}
assert.strictEqual(switchByLabel(tree, '玻璃外观').props.disabled, false, 'glass switch stays operable')
assert.strictEqual(rangeByLabel(tree, '玻璃模糊').props.disabled, false, 'glass stays adjustable while motion is off')
assert.strictEqual(rangeByLabel(tree, '玻璃饱和度').props.disabled, false)
for (const text of ['聚焦时', '常亮', '关闭']) {
  const button = findAll(tree, node => node.props['aria-pressed'] !== undefined && textOf(node) === text)[0]
  assert.strictEqual(button.props.disabled, true, 'rim sweep (' + text + ') is disabled while motion is off')
}
assert.strictEqual(kept.props.disabled, false, 'viewport on send stays selectable: keep is a position policy')
assert.strictEqual(sendButtons[0].props.disabled, false)

/* --- 3. persisted values snap to the slider step ------------------------ */

stored.set(KEY, JSON.stringify({ scale: 1.03, blur: 9.6, alpha: 41, saturate: 173, follow: 'nonsense', chat: 0, sheen: 'always' }))
tree = render()
assert.strictEqual(documentElement.dataset.dsmFollow, 'on', 'a mistyped switch falls back to its default')
assert.strictEqual(documentElement.dataset.dsmChat, 'on')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '175%', 'saturation snaps to its 5% step')
assert.deepStrictEqual(ranges(tree).map(node => node.props.value), [1.05, 10, 42, 175],
  'scale, blur, opacity and saturation snap to their steps')
assert.deepStrictEqual(ranges(tree).map(node => node.props['aria-valuetext']), ['1.05×', '10px', '42%', '175%'],
  'the readout shows the snapped value')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-glass-alpha-dark'), '34%', 'dark opacity derives from the snapped value')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-bubble-fill'), '72%', 'bubble fill derives from the snapped opacity')
assert.strictEqual(documentElement.dataset.dsmSheen, 'always')

stored.set(KEY, JSON.stringify({ saturate: 999 }))
tree = render()
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '200%', 'saturation clamps at 200%')
stored.set(KEY, JSON.stringify({ saturate: -50 }))
tree = render()
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '100%', 'saturation clamps at 100%')
assert.deepStrictEqual(ranges(tree).slice(1).map(node => node.props.value), [8, 40, 100], 'missing fields fall back to defaults')

/* --- 4. switches toggle by click ---------------------------------------- */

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

// Smooth follow toggles on its own and reaches its data attribute.
const treeFollow = render()
const followSwitch = switchByLabel(treeFollow, '输出时平滑跟随')
assert.strictEqual(followSwitch.props['aria-checked'], 'true')
pendingState = null
followSwitch.props.onClick()
assert.strictEqual(pendingState.follow, 'off', 'follow asks for off')
const afterFollow = render({ 1: pendingState })
assert.strictEqual(documentElement.dataset.dsmFollow, 'off', 'the runtime sees follow off')
assert.strictEqual(switchByLabel(afterFollow, '输出时平滑跟随').props['aria-checked'], 'false')
assert.strictEqual(switchByLabel(afterFollow, '对话区动效').props['aria-checked'], 'true', 'only follow changed')

// A disabled switch ignores direct activation too.
const treeDisabled = render({ 1: { ...DEFAULTS, chat: 'off' } })
const disabledFollow = switchByLabel(treeDisabled, '输出时平滑跟随')
assert.strictEqual(disabledFollow.props.disabled, true)
pendingState = null
disabledFollow.props.onClick()
assert.strictEqual(pendingState, null, 'a disabled switch is inert')

// With conversation motion off, follow is unavailable (no entrance to glide).
stored.set(KEY, JSON.stringify({ chat: 'off' }))
tree = render()
assert.strictEqual(switchByLabel(tree, '输出时平滑跟随').props.disabled, true, 'follow needs conversation motion')
assert.strictEqual(rangeByLabel(tree, '动效强度').props.disabled, false, 'motion itself is still on')
stored.clear()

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

// Sliders write numbers, publish the token and update the readout.
const treeSlider = render()
pendingState = null
rangeByLabel(treeSlider, '玻璃饱和度').props.onChange({ target: { value: '170' } })
assert.strictEqual(pendingState.saturate, 170, 'a range event becomes a number')
const afterSat = render({ 1: pendingState })
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '170%')
assert.strictEqual(rangeByLabel(afterSat, '玻璃饱和度').props.value, 170)
assert.strictEqual(rangeByLabel(afterSat, '玻璃饱和度').props['aria-valuetext'], '170%')
pendingState = null
rangeByLabel(afterSat, '动效强度').props.onChange({ target: { value: '1.35' } })
assert.strictEqual(pendingState.scale, 1.35)
const afterScale = render({ 1: pendingState })
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-scale'), '1.35')
assert.strictEqual(rangeByLabel(afterScale, '动效强度').props['aria-valuetext'], '1.35×')
pendingState = null
rangeByLabel(afterScale, '玻璃透明度').props.onChange({ target: { value: '80' } })
assert.strictEqual(pendingState.alpha, 80, 'opacity slider writes a number')
const afterAlpha = render({ 1: pendingState })
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-glass-alpha'), '80%')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-bubble-fill'), '92%', 'bubble fill caps at 92% to stay readable')

/* --- 5. glass off disables only its own detail controls ---------------- */

stored.set(KEY, JSON.stringify({ glass: 'off' }))
const treeGlass = render({ 2: true })
assert.strictEqual(documentElement.dataset.dsmGlass, 'off')
for (const label of ['玻璃模糊', '玻璃透明度', '玻璃饱和度']) {
  assert.strictEqual(rangeByLabel(treeGlass, label).props.disabled, true, label + ' is dimmed while glass is off')
}
for (const text of ['聚焦时', '常亮', '关闭']) {
  const button = findAll(treeGlass, node => node.props['aria-pressed'] !== undefined && textOf(node) === text)[0]
  assert.strictEqual(button.props.disabled, true, 'rim sweep (' + text + ') is disabled while glass is off')
}
assert.strictEqual(switchByLabel(treeGlass, '玻璃外观').props.disabled, false, 'the glass switch itself stays operable')
assert.strictEqual(switchByLabel(treeGlass, '玻璃外观').props['aria-checked'], 'false')
assert.strictEqual(rangeByLabel(treeGlass, '动效强度').props.disabled, false, 'motion controls are unaffected by glass')
assert.strictEqual(switchByLabel(treeGlass, '输出时平滑跟随').props.disabled, false)
assert.strictEqual(buttonByLabel(treeGlass, '玻璃饱和度').props.value, 130, 'disabled sliders still show the stored value')
stored.clear()

/* --- 6. change count and restore defaults ------------------------------- */

let treeReset = render()
assert.ok(textOf(treeReset).includes('全部为默认值'), 'the footer says the defaults are active')
assert.strictEqual(byText(treeReset, '恢复默认').props.disabled, true, 'nothing to restore at the defaults')
pendingState = null
rangeByLabel(treeReset, '玻璃饱和度').props.onChange({ target: { value: '175' } })
const dirty = render({ 1: pendingState })
assert.ok(textOf(dirty).includes('已改动 1 项'), 'the footer counts the changed setting')
const restoreDirty = byText(dirty, '恢复默认')
assert.strictEqual(restoreDirty.props.disabled, false, 'restore is available once something changed')
pendingState = null
restoreDirty.props.onClick()
assert.deepStrictEqual(pendingState, DEFAULTS, 'restore returns every field to its default')
const restored = render({ 1: pendingState })
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '130%', 'restoring publishes the default token again')
assert.strictEqual(byText(restored, '恢复默认').props.disabled, true)
assert.ok(textOf(restored).includes('全部为默认值'))

/* --- 7. persistence survives unmount and other windows ------------------ */

stored.clear()
const custom = { ...DEFAULTS, saturate: 175, follow: 'off' }
const mounted = render({ 1: custom })
assert.strictEqual(documentElement.dataset.dsmFollow, 'off')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '175%')
assert.strictEqual(stored.has(KEY), false, 'the write is still debounced while the page stays open')
unmount()
assert.ok(stored.has(KEY), 'unmount flushes the pending write instead of dropping it')
assert.deepStrictEqual(JSON.parse(stored.get(KEY)), custom, 'the flushed value is the latest state')

// Another window writes the settings key: this page adopts that state.
stored.clear()
render()
pendingState = null
stored.set(KEY, JSON.stringify({ ...DEFAULTS, saturate: 170, follow: 'off' }))
fireWindow('storage', { key: KEY, newValue: stored.get(KEY) })
assert.ok(pendingState !== null, 'a storage event asks the page to adopt the stored state')
assert.strictEqual(pendingState.saturate, 170)
assert.strictEqual(pendingState.follow, 'off')
const adopted = render({ 1: pendingState })
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '170%', 'adopted state reaches the DOM')
assert.strictEqual(documentElement.dataset.dsmFollow, 'off')

pendingState = null
fireWindow('storage', { key: 'some-other-key', newValue: 'x' })
assert.strictEqual(pendingState, null, 'unrelated storage keys are ignored')
stored.delete(KEY)
fireWindow('storage', { key: null })
assert.deepStrictEqual(pendingState, DEFAULTS, 'cleared storage reads back as the defaults')
const cleared = render({ 1: pendingState })
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '130%')
assert.strictEqual(documentElement.dataset.dsmFollow, 'on')
unmount()
assert.ok(stored.has(KEY), 'the unmount flush writes the adopted defaults back')

/* --- 8. the plugin disposer removes every root token -------------------- */

stored.clear()
tree = render()
assert.ok(windowListeners.get('storage').length > 0, 'the plugin listens for settings written by other windows')
const listenersBeforeDispose = windowListeners.get('storage').length
const published = {
  motion: documentElement.dataset.dsmMotion,
  sendScroll: documentElement.dataset.dsmSendScroll,
  follow: documentElement.dataset.dsmFollow,
  saturate: documentElement.style.getPropertyValue('--dsm-saturate'),
  bubble: documentElement.style.getPropertyValue('--dsm-bubble-fill'),
}
for (const dispose of disposers) dispose()
assert.strictEqual(documentElement.dataset.dsmFollow, undefined, 'dsmFollow is removed with the plugin')
assert.strictEqual(documentElement.dataset.dsmSendScroll, undefined)
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-saturate'), '', 'the saturation token is removed with the plugin')
assert.strictEqual(documentElement.style.getPropertyValue('--dsm-bubble-fill'), '', 'the bubble fill token is removed with the plugin')
assert.strictEqual(windowListeners.get('storage').length, listenersBeforeDispose - 1, 'the plugin storage listener is removed with the plugin')

console.log('SETTINGS_OK switches:', all.length, 'advanced:', advanced.props['aria-expanded'],
  'motion:', published.motion, 'sendScroll:', published.sendScroll, 'follow:', published.follow, 'saturate:', published.saturate, 'bubble:', published.bubble)
// The client's own timers (the 1s session watch) would keep this shim alive.
process.exit(0)
