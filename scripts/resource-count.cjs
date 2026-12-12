const fs = require('node:fs')
const s = fs.readFileSync('client.js', 'utf8')
const pairs = [
  ['new MutationObserver', /new MutationObserver/g],
  ['.disconnect()', /\.disconnect\(\)/g],
  ['setInterval(', /setInterval\(/g],
  ['clearInterval(', /clearInterval\(/g],
  ['setTimeout(', /setTimeout\(/g],
  ['clearTimeout(', /clearTimeout\(/g],
  ['requestAnimationFrame(', /requestAnimationFrame\(/g],
  ['cancelAnimationFrame(', /cancelAnimationFrame\(/g],
  ['addEventListener(', /addEventListener\(/g],
  ['removeEventListener(', /removeEventListener\(/g],
  ['createMotionEngine()', /createMotionEngine\(\)/g],
  ['.dispose()', /\.dispose\(\)/g],
  ['engine.play(', /Motion\.play\(|engine\.play\(/g],
  ['engine.enter(', /Motion\.enter\(|engine\.enter\(/g],
]
for (const [label, re] of pairs) console.log(label.padEnd(24), (s.match(re) || []).length)
