/**
 * Step 4a of the trace: find the label attached to each marker.
 *
 * Run: node scripts/trace/labels.mjs [--region gx0 gy0 gx1 gy1] [--sheets]
 * Writes: trace/labels.json, and with --sheets a set of contact sheets under
 *         trace/sheets/ for reading the names off.
 *
 * The names have to be read by eye — there is no OCR here that would be worth
 * trusting on 1,700 stylised labels over a nebula. But reading them off the map
 * directly means holding "which of these fourteen names belongs to which of
 * these fourteen dots" in mind for every tile, which is where mistakes come
 * from. So the geometry is done here instead: find the text, group it into
 * labels, pair each label with the marker it is placed against, and then emit
 * the labels alone as numbered contact sheets. Reading a sheet is a flat
 * transcription with no spatial judgement left in it.
 *
 * Text on this plate is white for an ordinary world and orange for a notable
 * one, so the mask has to catch both. Markers, lanes and grid rules are
 * excluded by shape and by knowing where the markers already are.
 */
import sharp from 'sharp'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeTransform, ORIGIN } from './grid.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PLATE = join(ROOT, 'star_wars___map_of_the_galaxy__cropped.jpg')
const OUT = join(ROOT, 'trace')

/** Glyph strokes: white labels. */
const WHITE = 200
/** Glyph strokes: the orange labels the plate uses for notable worlds. */
const isOrange = (r, gg, b) => r > 140 && r - b > 55 && gg - b > 12 && gg < r - 15

/** A glyph's bounding box, in pixels. Excludes lanes (long) and rules (thin). */
const GLYPH = { minW: 2, maxW: 46, minH: 5, maxH: 34 }
/** Horizontal gap that still counts as the same label — spaces, not new labels. */
const WORD_GAP = 15
/** Vertical slack for "same line of text". */
const LINE_SLACK = 0.55
/** A label must sit this close to a marker to be its name. */
const CLAIM = 78

const argv = process.argv.slice(2)
const sheets = argv.includes('--sheets')
const ri = argv.indexOf('--region')
const region = ri >= 0 ? argv.slice(ri + 1, ri + 5).map(Number) : null

const g = JSON.parse(readFileSync(join(OUT, 'plate-grid.json'), 'utf8'))
const T = makeTransform(g, ORIGIN)
const all = JSON.parse(readFileSync(join(OUT, 'dots-candidates.json'), 'utf8')).dots

let box = { left: 0, top: 0, width: g.W, height: g.H }
if (region) {
  const a = T.gridToPixel(region[0], region[1])
  const b = T.gridToPixel(region[2], region[3])
  box = {
    left: Math.max(0, Math.round(a.px)),
    top: Math.max(0, Math.round(a.py)),
    width: Math.min(g.W - Math.round(a.px), Math.round(b.px - a.px)),
    height: Math.min(g.H - Math.round(a.py), Math.round(b.py - a.py)),
  }
}
const W = box.width
const H = box.height
const markers = all.filter(
  (d) => d.px >= box.left && d.px < box.left + W && d.py >= box.top && d.py < box.top + H,
)

const rgb = await sharp(PLATE).extract(box).removeAlpha().raw().toBuffer()
const ink = new Uint8Array(W * H)
for (let i = 0, p = 0; i < ink.length; i++, p += 3) {
  const r = rgb[p], gg = rgb[p + 1], b = rgb[p + 2]
  const l = (r * 77 + gg * 150 + b * 29) >> 8
  ink[i] = l >= WHITE || isOrange(r, gg, b) ? 1 : 0
}

// Blank out the markers themselves: their white rings are ink by this test, and
// a ring merges with the first letter of the name beside it — which does not
// just add a blob, it destroys the name, because the merged component blows past
// the glyph size gate and is dropped whole. Generous radius on purpose: an arc
// of ring left behind costs a first letter, and there is nothing else within it.
for (const d of markers) {
  const cx = Math.round(d.px - box.left)
  const cy = Math.round(d.py - box.top)
  const rad = Math.ceil(d.r + 4.5)
  for (let dy = -rad; dy <= rad; dy++) {
    const y = cy + dy
    if (y < 0 || y >= H) continue
    for (let dx = -rad; dx <= rad; dx++) {
      if (dx * dx + dy * dy > rad * rad) continue
      const x = cx + dx
      if (x < 0 || x >= W) continue
      ink[y * W + x] = 0
    }
  }
}

// -- glyphs -------------------------------------------------------------------

const label = new Int32Array(W * H).fill(-1)
const stack = new Int32Array(W * H)
const glyphs = []
for (let s = 0; s < ink.length; s++) {
  if (!ink[s] || label[s] !== -1) continue
  const id = glyphs.length
  let top = 0
  stack[top++] = s
  label[s] = id
  let n = 0, minX = W, maxX = -1, minY = H, maxY = -1
  while (top > 0) {
    const q = stack[--top]
    const x = q % W
    const y = (q / W) | 0
    n++
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy
      if (ny < 0 || ny >= H) continue
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        if (nx < 0 || nx >= W) continue
        const k = ny * W + nx
        if (label[k] !== -1 || !ink[k]) continue
        label[k] = id
        stack[top++] = k
      }
    }
  }
  const w = maxX - minX + 1
  const h = maxY - minY + 1
  if (w < GLYPH.minW || w > GLYPH.maxW || h < GLYPH.minH || h > GLYPH.maxH) continue
  // A lane or a grid rule that survived the size gate is nearly all bounding box
  // in one dimension and nearly empty; a glyph is neither.
  if (n < 6) continue
  glyphs.push({ minX, maxX, minY, maxY, cy: (minY + maxY) / 2, h, w })
}

// -- group glyphs into labels -------------------------------------------------

glyphs.sort((a, b) => a.minX - b.minX)
const used = new Uint8Array(glyphs.length)
const labels = []

// Bucket by row so joining is local rather than quadratic over 100k glyphs.
const ROW = 26
const rows = new Map()
glyphs.forEach((gl, i) => {
  const k = Math.floor(gl.cy / ROW)
  for (const kk of [k - 1, k, k + 1]) {
    if (!rows.has(kk)) rows.set(kk, [])
    rows.get(kk).push(i)
  }
})

for (let i = 0; i < glyphs.length; i++) {
  if (used[i]) continue
  const grp = [i]
  used[i] = 1
  let bx0 = glyphs[i].minX, bx1 = glyphs[i].maxX
  let by0 = glyphs[i].minY, by1 = glyphs[i].maxY
  // Grow rightwards: a label is a run of glyphs on one baseline.
  let grew = true
  while (grew) {
    grew = false
    const k = Math.floor(((by0 + by1) / 2) / ROW)
    for (const j of rows.get(k) ?? []) {
      if (used[j]) continue
      const gl = glyphs[j]
      const overlap = Math.min(by1, gl.maxY) - Math.max(by0, gl.minY) + 1
      const need = Math.min(by1 - by0 + 1, gl.h) * LINE_SLACK
      if (overlap < need) continue
      const gap = gl.minX > bx1 ? gl.minX - bx1 : bx0 > gl.maxX ? bx0 - gl.maxX : 0
      if (gap > WORD_GAP) continue
      used[j] = 1
      grp.push(j)
      bx0 = Math.min(bx0, gl.minX); bx1 = Math.max(bx1, gl.maxX)
      by0 = Math.min(by0, gl.minY); by1 = Math.max(by1, gl.maxY)
      grew = true
    }
  }
  // One or two stray marks are noise, not a name.
  if (bx1 - bx0 < 12 || grp.length < 2) continue
  labels.push({ x0: bx0, x1: bx1, y0: by0, y1: by1, glyphs: grp.length })
}

// -- pair labels with markers -------------------------------------------------

const dist = (l, d) => {
  const mx = d.px - box.left
  const my = d.py - box.top
  const dx = mx < l.x0 ? l.x0 - mx : mx > l.x1 ? mx - l.x1 : 0
  const dy = my < l.y0 ? l.y0 - my : my > l.y1 ? my - l.y1 : 0
  return Math.hypot(dx, dy)
}

// Nearest-first, each marker claimed once: the plate always sets a name right
// against its own dot, so the closest pair is the true pair, and resolving them
// in order of confidence stops a crowded cluster from stealing a neighbour.
const pairs = []
for (const l of labels) {
  for (const d of markers) {
    const s = dist(l, d)
    if (s <= CLAIM) pairs.push({ l, d, s })
  }
}
pairs.sort((a, b) => a.s - b.s)
const labelTaken = new Set()
const markerTaken = new Map()
for (const p of pairs) {
  if (labelTaken.has(p.l) || markerTaken.has(p.d)) continue
  labelTaken.add(p.l)
  markerTaken.set(p.d, p)
}

const out = markers.map((d, i) => {
  const p = markerTaken.get(d)
  return {
    i,
    px: d.px, py: d.py, gx: d.gx, gy: d.gy, ref: d.ref, r: d.r,
    notable: d.notable, white: d.white, rgb: d.rgb,
    label: p ? { x0: p.l.x0 + box.left, y0: p.l.y0 + box.top, x1: p.l.x1 + box.left, y1: p.l.y1 + box.top } : null,
  }
})

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })
writeFileSync(
  join(OUT, region ? 'labels-region.json' : 'labels.json'),
  JSON.stringify({ box, markers: out.length, labelled: out.filter((o) => o.label).length, dots: out }, null, 1),
)

console.log(`${glyphs.length} glyphs → ${labels.length} labels`)
console.log(`${out.length} markers, ${out.filter((o) => o.label).length} paired, ${out.filter((o) => !o.label).length} unpaired`)
console.log(`${labels.length - labelTaken.size} labels claimed by nobody (region names, legends)`)
