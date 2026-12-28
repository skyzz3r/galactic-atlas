/**
 * Learn the typeface's per-character widths, so a name can be predicted rather
 * than read.
 *
 * The map's labels are hard to read: small, stylised, over a nebula, crossed by
 * hyperlanes. The legend's index is the same typeface but ideal — large, clean,
 * on flat black — and its text is already known, because it was transcribed in
 * full. So the character metrics are fitted there, on ~1,470 samples, and then
 * used to predict how wide any name would be printed on the map.
 *
 * That turns label matching into arithmetic: for a given cell the index names
 * the few worlds in it, each name predicts a width, and the printed labels are
 * assigned to the names whose widths they match. No character is ever
 * recognised, so nothing depends on reading 1,500 labels correctly.
 *
 * Run: node scripts/trace/metrics.mjs   → trace/metrics.json
 */
import sharp from 'sharp'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = join(ROOT, 'star_wars___map_of_the_galaxy__updated__04_2026__by_86botond_dk0a06y.jpg')

// Geometry of the index, measured in index-strips.mjs.
const COLUMNS = [
  [140, 340], [517, 714], [856, 1040], [1210, 1399], [1533, 1702],
  [1800, 1995], [2155, 2341], [2525, 2701], [2852, 3039], [3160, 3346],
]
const ROW0 = 420
const PITCH = 20.829
const INK = 90

const { data: lum, info } = await sharp(SRC).greyscale().raw().toBuffer({ resolveWithObject: true })
const W = info.width

/** Horizontal ink extent of one index entry's name. */
function nameExtent(col, row) {
  const [x0, x1] = COLUMNS[col]
  const yc = ROW0 + row * PITCH
  const y0 = Math.round(yc - 2)
  const y1 = Math.round(yc + 12)
  let lo = -1, hi = -1
  for (let x = x0; x <= x1; x++) {
    let on = false
    for (let y = y0; y <= y1; y++) if (lum[y * W + x] >= INK) { on = true; break }
    if (on) { if (lo < 0) lo = x; hi = x }
  }
  return lo < 0 ? null : { lo, hi, width: hi - lo + 1 }
}

// -- gather samples -----------------------------------------------------------

const JSON_DIR = join(ROOT, 'trace', 'index', 'json')
const samples = []
for (const f of readdirSync(JSON_DIR).filter((n) => /^col-\d\d\.json$/.test(n)).sort()) {
  const doc = JSON.parse(readFileSync(join(JSON_DIR, f), 'utf8'))
  doc.entries.forEach(([name], row) => {
    const e = nameExtent(doc.column - 1, row)
    if (e) samples.push({ name, width: e.width })
  })
}
console.log(`${samples.length} index entries measured`)

// -- fit per-character advance widths ----------------------------------------

// Every name is a sum of its characters' advances, so this is a plain linear
// system: one row per name, one unknown per character. Solved by ridge-damped
// normal equations — rare characters would otherwise be fitted by noise alone.
const chars = [...new Set(samples.flatMap((s) => [...s.name.toUpperCase()]))].sort()
const idx = new Map(chars.map((c, i) => [c, i]))
const N = chars.length

const A = Array.from({ length: N }, () => new Float64Array(N))
const b = new Float64Array(N)
for (const s of samples) {
  const counts = new Float64Array(N)
  for (const c of s.name.toUpperCase()) counts[idx.get(c)]++
  for (let i = 0; i < N; i++) {
    if (!counts[i]) continue
    b[i] += counts[i] * s.width
    for (let j = 0; j < N; j++) if (counts[j]) A[i][j] += counts[i] * counts[j]
  }
}
const LAMBDA = 1.0
const PRIOR = 11
for (let i = 0; i < N; i++) { A[i][i] += LAMBDA; b[i] += LAMBDA * PRIOR }

// Gaussian elimination with partial pivoting.
const M = A.map((r, i) => Float64Array.from([...r, b[i]]))
for (let c = 0; c < N; c++) {
  let p = c
  for (let r = c + 1; r < N; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
  ;[M[c], M[p]] = [M[p], M[c]]
  const d = M[c][c]
  if (Math.abs(d) < 1e-9) continue
  for (let j = c; j <= N; j++) M[c][j] /= d
  for (let r = 0; r < N; r++) {
    if (r === c || !M[r][c]) continue
    const k = M[r][c]
    for (let j = c; j <= N; j++) M[r][j] -= k * M[c][j]
  }
}
const width = {}
chars.forEach((c, i) => { width[c] = +M[i][N].toFixed(3) })

/** Predicted printed width of a name, in index pixels. */
export function predict(name, w = width) {
  let t = 0
  for (const c of name.toUpperCase()) t += w[c] ?? PRIOR
  return t
}

// -- how good is it? ----------------------------------------------------------

const errs = samples.map((s) => predict(s.name) - s.width)
const abs = errs.map(Math.abs).sort((a, b) => a - b)
const mean = abs.reduce((a, c) => a + c, 0) / abs.length
console.log(`fit residual: mean ${mean.toFixed(2)} px, median ${abs[abs.length >> 1].toFixed(2)}, p95 ${abs[Math.floor(abs.length * 0.95)].toFixed(2)}`)
console.log(`  as a share of name width: ${(100 * mean / (samples.reduce((a, s) => a + s.width, 0) / samples.length)).toFixed(1)}%`)

// The discriminating question is not "how wide is this name" but "can two names
// be told apart", so measure that directly: for a random pair, how often does
// the predicted width order match the true order?
let pairs = 0, agree = 0
for (let i = 0; i < samples.length; i += 7) {
  for (let j = i + 1; j < samples.length; j += 11) {
    const dt = samples[i].width - samples[j].width
    if (Math.abs(dt) < 4) continue
    const dp = predict(samples[i].name) - predict(samples[j].name)
    pairs++
    if (Math.sign(dt) === Math.sign(dp)) agree++
  }
}
console.log(`pairwise order agreement: ${(100 * agree / pairs).toFixed(1)}% over ${pairs} pairs at least 4px apart`)

writeFileSync(join(ROOT, 'trace', 'metrics.json'), JSON.stringify({
  note: 'Per-character advance widths fitted on the legend index, in index pixels. Scale to the map with `scale`.',
  samples: samples.length,
  residualPx: +mean.toFixed(2),
  width,
}, null, 1))
console.log('→ trace/metrics.json')
console.log('widest:', Object.entries(width).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([c, w]) => `${c}=${w.toFixed(1)}`).join(' '))
console.log('narrowest:', Object.entries(width).sort((a, b) => a[1] - b[1]).slice(0, 6).map(([c, w]) => `${c}=${w.toFixed(1)}`).join(' '))
