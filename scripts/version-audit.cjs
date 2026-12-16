#!/usr/bin/env node
// Release version audit.
//
// The user's rule: after a release, no live file may still name an older
// version. package.json is the single source of truth; this script reads its
// version and checks every other public text file in the repository.
//
//   - Every semver-like plugin token (1.x.y, optionally prefixed with v) in a
//     live file must equal the current version. Host versions (0.x.y) and
//     decimals such as cubic-bezier values are not plugin versions.
//   - The two console lines in client.js and the install URL + console samples
//     in both READMEs must name the current version explicitly.
//   - The top entry of CHANGELOG.md must be the current version. Older
//     CHANGELOG entries are the one intentional place where past version
//     numbers remain: that is what a changelog is for.
//   - assets/social-preview.png is a rendered card whose footer prints the
//     version, so text scanning cannot see it. The image carries a PNG tEXt
//     marker with the same version; a stale card fails the audit until it is
//     regenerated with the current one.
//
// Run before tagging:  node scripts/version-audit.cjs   → VERSION_OK <version> ...
// Not a browser and not part of the shipped bundle; it only reads files.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')
const problems = []
const fail = message => problems.push(message)

/* --- the version this release claims to be ------------------------------- */

const pkg = JSON.parse(read('package.json'))
const current = pkg.version
if (typeof current !== 'string' || !/^\d+\.\d+\.\d+$/.test(current)) {
  console.error(`VERSION_AUDIT_FAILED: package.json version is not plain semver: ${JSON.stringify(current)}`)
  process.exit(1)
}
const prefixed = `v${current}`
const currentToken = new RegExp(`^v?${current.replace(/\./g, '\\.')}$`)

/* --- which files are live ------------------------------------------------ */

let tracked = null
try {
  tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
} catch {
  // Without git (for example a source archive) fall back to a directory walk.
  tracked = null
}

const BINARY = /\.(png|jpe?g|webp|gif|ico|bmp|avif|woff2?|ttf|eot|otf|zip|gz|tgz|tar|pdf|mp4|webm|mov)$/i
const HISTORY = new Set(['CHANGELOG.md'])
const PRIVATE = new Set(['MEMORY.md'])

function walk (dir, prefix = '') {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) out.push(...walk(path.join(dir, entry.name), rel))
    else out.push(rel)
  }
  return out
}

const files = (tracked ?? walk(root))
  .map(file => file.replace(/\\/g, '/'))
  .filter(file => !BINARY.test(file) && !PRIVATE.has(file))
  .filter(file => !file.startsWith('.git/'))
  .sort()

/* --- 1. no live file may name any other plugin version ------------------- */

// Major >= 1 with an optional leading v. Host requirements are 0.3.0-rc.1 and
// therefore outside this pattern; timings use "ms"/"px" not dots.
const PLUGIN_VERSION = /\bv?[1-9]\d*\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\b/g
let liveTokens = 0
let scannedFiles = 0
const liveFiles = files.filter(file => !HISTORY.has(file))

for (const file of liveFiles) {
  let text
  try { text = read(file) } catch { continue }
  scannedFiles += 1
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    for (const match of line.matchAll(PLUGIN_VERSION)) {
      liveTokens += 1
      if (!currentToken.test(match[0])) {
        fail(`${file}:${index + 1} names a stale version "${match[0]}" — expected ${current} (or ${prefixed})`)
      }
    }
  }
}

/* --- 2. the places a release always has to touch ------------------------- */

const client = read('client.js')
const bootLines = [`${prefixed} module evaluated`, `${prefixed} active (19 controllers)`]
for (const line of bootLines) {
  const count = client.split(line).length - 1
  if (count !== 1) fail(`client.js must contain "${line}" exactly once (found ${count})`)
}

const installUrl = `https://github.com/GGbond553/dsh-better-UI-Motion/releases/download/${prefixed}/dsh-better-ui-motion-${current}.tgz`
for (const file of ['README.md', 'README.en.md']) {
  const text = read(file)
  if (!text.includes(installUrl)) fail(`${file} is missing the current install URL ${installUrl}`)
  for (const line of bootLines) {
    if (!text.includes(line)) fail(`${file} is missing the console sample "${line}"`)
    if (!text.includes(`[dsh-better-ui-motion] ${line}`)) {
      fail(`${file} is missing the prefixed console sample "[dsh-better-ui-motion] ${line}"`)
    }
  }
}

if (!pkg.repository || !String(pkg.repository.url).includes('GGbond553/dsh-better-UI-Motion')) {
  fail('package.json repository.url no longer points at the public repository the install URL uses')
}
if (!pkg.engines || typeof pkg.engines.dsh !== 'string' || pkg.engines.dsh === '') {
  fail('package.json engines.dsh must declare the supported host range')
}

/* --- 3. history: only the newest changelog entry may be the headline ----- */

const changelog = read('CHANGELOG.md')
const newest = /^## \[(\d+\.\d+\.\d+)\]/m.exec(changelog)
if (newest === null) {
  fail('CHANGELOG.md has no "## [x.y.z]" entry')
} else if (newest[1] !== current) {
  fail(`CHANGELOG.md newest entry is [${newest[1]}] but package.json is ${current}`)
}
const topStart = changelog.search(/^## \[/m)
const nextAfterTop = topStart === -1 ? -1 : changelog.indexOf('\n## [', topStart + 4)
const topEntry = topStart === -1 ? '' : changelog.slice(topStart, nextAfterTop === -1 ? changelog.length : nextAfterTop)
if (!topEntry.includes(`## [${current}]`)) fail(`CHANGELOG.md top entry must be [${current}]`)
if (topEntry.replace(/^## \[[^\n]*\n/, '').trim().length < 40) fail(`CHANGELOG.md entry [${current}] has no release notes`)

/* --- 4. the rendered social card: version baked into pixels -------------- */

const preview = fs.readFileSync(path.join(root, 'assets/social-preview.png'))
const PNG_SIGNATURE = '89504e470d0a1a0a'
let previewVersion = null
if (preview.length < 24 || preview.subarray(0, 8).toString('hex') !== PNG_SIGNATURE) {
  fail('assets/social-preview.png is not a PNG')
} else {
  const width = preview.readUInt32BE(16)
  const height = preview.readUInt32BE(20)
  if (width !== 1280 || height !== 630) fail(`assets/social-preview.png must be 1280×630 (is ${width}×${height})`)
  let offset = 8
  while (offset + 12 <= preview.length) {
    const length = preview.readUInt32BE(offset)
    const type = preview.toString('latin1', offset + 4, offset + 8)
    const data = preview.subarray(offset + 8, offset + 8 + length)
    if (type === 'tEXt') {
      const zero = data.indexOf(0)
      const keyword = data.toString('latin1', 0, zero)
      const value = data.toString('latin1', zero + 1)
      if (keyword === 'Comment' && value.startsWith('dsh-better-UI-Motion social preview v')) previewVersion = value.split(' v').pop()
    }
    offset += 12 + length
    if (type === 'IEND') break
  }
  if (previewVersion !== current) {
    fail(`assets/social-preview.png carries version ${JSON.stringify(previewVersion)} (tEXt Comment) but package.json is ${current} — regenerate the card and embed the v${current} marker`)
  }
}

/* --- verdict ------------------------------------------------------------- */

if (problems.length > 0) {
  console.error(`VERSION_AUDIT_FAILED (package.json ${current})`)
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}

console.log(`VERSION_OK ${current} · ${liveTokens} live version tokens in ${scannedFiles} files all current · ` +
  `console lines + README install URL + CHANGELOG top entry [${current}] + social-preview.png v${previewVersion} · ` +
  `history only in CHANGELOG.md`)
