/**
 * Look again, harder, in the cells where the detector came up short.
 *
 * The index says how many worlds are in each cell, so a cell with fewer markers
 * than names is not ambiguous — it is a cell where the detector missed
 * something. 18 cells are short, by 31 markers in total.
 *
 * Rather than loosen the thresholds everywhere, which would invent markers
 * across the whole plate, this re-scans ONLY the deficient cells with a lower
 * bar, and keeps only as many new markers as that cell is actually missing,
 * best first. The index is what makes that safe: there is a known right answer
 * for how many to accept.
 *
 * Run: node scripts/trace/rescue.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeTransform, ORIGIN } from './grid.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const T = join(ROOT, 'trace')
const g = JSON.parse(readFileSync(join(T, 'plate-grid.json'), 'utf8'))
const tf = makeTransform(g, ORIGIN)
const short = JSON.parse(readFileSync(join(T, 'short-cells.json'), 'utf8'))
const base = JSON.parse(readFileSync(join(T, 'dots-candidates.json'), 'utf8'))

const existing = base.dots.map((d) => ({ px: d.px, py: d.py }))
const far = (px, py, min) => existing.every((e) => Math.hypot(e.px - px, e.py - py) > min)

const relaxed = {
  ...process.env,
  DOTS_BRIGHT: '168',     // a ring printed over the dark rim never reaches 186
  DOTS_CONTRAST: '16',    // a disc on a background close to its own tint
  DOTS_SLOP: '3.4',       // a ring a lane runs through is less round
  DOTS_MISSES: '4',
}

let added = 0
const fresh = []
for (const { cell, short: need } of short) {
  const gx = cell.charCodeAt(0) - 65 + tf.colShift
  const gy = +cell.split('-')[1]
  try {
    execFileSync('node', [join(ROOT, 'scripts', 'trace', 'dots.mjs'), '--region',
      String(gx), String(gy), String(gx + 1), String(gy + 1)], { env: relaxed, stdio: 'pipe' })
  } catch { continue }
  const found = JSON.parse(readFileSync(join(T, 'dots-region.json'), 'utf8')).dots
  // Strongest contrast first — the most marker-like of the new candidates — and
  // never more than the cell is short.
  const extra = found
    .filter((d) => far(d.px, d.py, Math.max(6, d.r)))
    .sort((a, b) => b.contrast - a.contrast)
    .slice(0, need)
  for (const d of extra) {
    existing.push({ px: d.px, py: d.py })
    fresh.push({ ...d, rescued: true })
    added++
  }
  if (extra.length) console.log(`${cell}: short ${need}, recovered ${extra.length}`)
}

const out = { ...base, count: base.dots.length + fresh.length, dots: [...base.dots, ...fresh] }
out.dots.sort((a, b) => (a.gy | 0) - (b.gy | 0) || a.gx - b.gx)
writeFileSync(join(T, 'dots-candidates.json'), JSON.stringify(out, null, 1))
console.log(`\nrecovered ${added} of ${short.reduce((a, s) => a + s.short, 0)} missing markers → ${out.count} total`)
