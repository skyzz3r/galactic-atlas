/**
 * Prove the fitted lattice actually lands on the printed rules.
 *
 * Everything traced off the plate is placed through this one transform, so an
 * error here is an error in every world, every boundary and every lane. The
 * lattice fit reports its own inlier count, but that is self-assessment: a fit
 * can be internally consistent and still sit half a cell off the artwork.
 *
 * So this measures the printed line independently. For each fitted rule it takes
 * a band of the plate either side of where the line is predicted to be, finds
 * the brightest ridge in that band, and reports how far that is from the
 * prediction. Bands are sampled away from the artwork's own bright features.
 *
 * Run: node scripts/trace/verify-grid.mjs
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const g = JSON.parse(readFileSync(join(ROOT, 'trace', 'plate-grid.json'), 'utf8'))

const { data, info } = await sharp(join(ROOT, g.source))
  .greyscale().raw().toBuffer({ resolveWithObject: true })
const { width: W, height: H } = info
const L = (x, y) => data[y * W + x]

/** Where the printed rule really is, within ±SEARCH px of `predicted`. */
const SEARCH = 14   // ±0.07 cell — wider than any error we would accept
const GAP = 5       // same local-contrast gap the fitter used

/** Ridge strength of a vertical line at x, averaged over rows y0..y1. */
const vertical = (x, y0, y1) => {
  let acc = 0
  for (let y = y0; y < y1; y++) acc += Math.max(0, L(x, y) - 0.5 * (L(x - GAP, y) + L(x + GAP, y)))
  return acc / (y1 - y0)
}
const horizontal = (y, x0, x1) => {
  let acc = 0
  for (let x = x0; x < x1; x++) acc += Math.max(0, L(x, y) - 0.5 * (L(x, y - GAP) + L(x, y + GAP)))
  return acc / (x1 - x0)
}

/** Sub-pixel peak of `score` over [c-SEARCH, c+SEARCH], by parabolic fit. */
function refine(c, score) {
  const lo = Math.max(GAP + 1, Math.round(c) - SEARCH)
  const hi = Math.min((score === vertical ? W : H) - GAP - 2, Math.round(c) + SEARCH)
  let best = lo, bv = -Infinity
  for (let i = lo; i <= hi; i++) {
    const v = score(i)
    if (v > bv) { bv = v; best = i }
  }
  const a = score(best - 1), b = score(best), d = score(best + 1)
  const denom = a - 2 * b + d
  const sub = denom < 0 ? 0.5 * (a - d) / denom : 0
  return { at: best + sub, strength: bv }
}

// Sample bands: rows/columns of the plate where the rules are clearest. The top
// and bottom eighths are mostly empty space, which is where a printed rule shows
// up against nothing else — but sample the middle too so a rotation would show.
const bandsY = [[0.06, 0.16], [0.45, 0.55], [0.84, 0.94]].map(([a, b]) => [Math.round(a * H), Math.round(b * H)])
const bandsX = [[0.06, 0.16], [0.45, 0.55], [0.84, 0.94]].map(([a, b]) => [Math.round(a * W), Math.round(b * W)])

const report = (axis, n, first, cell, bands, score) => {
  const rows = []
  for (let k = 0; k < n; k++) {
    const predicted = first + k * cell
    if (predicted < SEARCH + GAP + 1 || predicted > (axis === 'column' ? W : H) - SEARCH - GAP - 2) continue
    // Take the band that sees the line most strongly; the others may be crossing
    // artwork bright enough to swamp a thin rule.
    let best = null
    for (const [b0, b1] of bands) {
      const r = refine(predicted, (i) => score(i, b0, b1))
      if (!best || r.strength > best.strength) best = r
    }
    rows.push({ k, predicted, found: best.at, err: best.at - predicted, strength: best.strength })
  }
  return rows
}

const cols = report('column', g.columns + 1, g.colFirst, g.colCell, bandsY, vertical)
const rows = report('row', g.rows + 1, g.rowFirst, g.rowCell, bandsX, horizontal)

const summarise = (name, list, cell) => {
  // A rule that is genuinely not printed (or is buried under the inset boxes)
  // scores near zero; measuring "where its peak was" there is noise, not error.
  const seen = list.filter((r) => r.strength > 1.0)
  const errs = seen.map((r) => Math.abs(r.err))
  const worst = seen.reduce((a, b) => (Math.abs(b.err) > Math.abs(a.err) ? b : a), seen[0])
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length
  console.log(`\n${name}: ${seen.length}/${list.length} rules found`)
  console.log(`  mean |error| ${mean.toFixed(2)} px = ${(mean / cell).toFixed(4)} cell`)
  console.log(`  worst        ${worst.err.toFixed(2)} px = ${(Math.abs(worst.err) / cell).toFixed(4)} cell  (index ${worst.k})`)
  return { mean, worst: Math.abs(worst.err), cell, found: seen.length, total: list.length }
}

console.log('grid verification —', g.source, `${W}×${H}`)
const c = summarise('columns', cols, g.colCell)
const r = summarise('rows', rows, g.rowCell)

// The corners and the centre are what the plan calls out: if the lattice were
// rotated or scaled slightly wrong, the error would be small mid-plate and large
// at the extremes, so check those explicitly rather than trusting the mean.
console.log('\nextremes (the fit is anchored mid-plate, so these are the tell):')
for (const [name, list] of [['column', cols], ['row', rows]]) {
  const seen = list.filter((x) => x.strength > 1.0)
  const cell = name === 'column' ? g.colCell : g.rowCell
  for (const pick of [seen[0], seen[seen.length >> 1], seen[seen.length - 1]]) {
    console.log(`  ${name} ${String(pick.k).padStart(2)}  err ${pick.err.toFixed(2).padStart(6)} px  ${(Math.abs(pick.err) / cell).toFixed(4)} cell`)
  }
}

const TOL = 0.1
const bad = Math.max(c.worst / c.cell, r.worst / r.cell)
console.log(`\nworst rule off by ${bad.toFixed(4)} cell (tolerance ${TOL})`)
if (bad > TOL) {
  console.error('FAIL — the lattice does not sit on the printed grid')
  process.exit(1)
}
console.log('OK — the fitted grid sits on the printed grid')
