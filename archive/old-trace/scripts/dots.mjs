/**
 * Step 2 of the trace: find every world marker on the plate.
 *
 * Run: node scripts/trace/dots.mjs [--debug] [--region gx0 gy0 gx1 gy1]
 * Writes: trace/dots-candidates.json  (+ trace/tiles/_dots-debug.png with --debug)
 *
 * The plate draws a world as a filled disc inside a thick WHITE RING — a muted
 * slate-blue fill for an ordinary world, a saturated blue one for a notable
 * world with an orange label. The ring is the thing to detect.
 *
 * The obvious approach — threshold to bright, take connected components, keep
 * the round ones — does not work here, for two reasons that only show up at
 * magnification. Hyperlanes are the same white as the rings and run *into* every
 * marker they serve, so ring and lane fuse into one component with a meaningless
 * bounding box. And the label text is the same white again, so the components
 * that do stay separate are mostly letters, with "o" indistinguishable from a
 * small world.
 *
 * So this detects by SHAPE instead of by connectivity: a marker centre is a
 * point from which the nearest white pixel is the same distance in every
 * direction. Letters fail it (an "o" is elliptical and its neighbours are
 * close), lanes fail it (a line is only equidistant along one axis), and a ring
 * fused to three lanes still passes, because the ring is still there.
 *
 * The scan is pruned to O(pixels) by two row-wise passes that give each pixel
 * the distance to the next white pixel left and right; only where those agree is
 * the full radial test run.
 *
 * Deliberately over-detects: a false marker costs one line to delete during the
 * naming pass, a missed one costs a world.
 */
import sharp from 'sharp'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeTransform, ORIGIN } from './grid.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PLATE = join(ROOT, 'star_wars___map_of_the_galaxy__cropped.jpg')
const OUT = join(ROOT, 'trace')

/** Ring stroke is near-white; the plate's background never gets close. */
const env = (k, d) => (process.env[k] != null ? Number(process.env[k]) : d)
const BRIGHT = env('DOTS_BRIGHT', 186)
/** Ring centreline radii to accept, in pixels. */
const MIN_R = env('DOTS_MIN_R', 4)
const MAX_R = 24

/**
 * What is inside the ring.
 *
 * A world's disc is TINTED TO ITS REGION — saturated blue out in the Rim, salmon
 * over the Core's brown bulge, and every band between. So there is no absolute
 * fill colour to test for. What is always true is that the disc differs from the
 * paper around it, while a letter's "interior" is just more paper. Hence the
 * test is local contrast: mean colour inside the ring against mean colour in an
 * annulus outside it.
 *
 * That the fill carries the region is a bonus the naming pass gets for free —
 * the hue at each marker says which band the plate put it in.
 */
const CONTRAST = env('DOTS_CONTRAST', 26)
/** Distance from the ring at which background is sampled, in ring radii. */
const BG_INNER = 1.7
const BG_OUTER = 2.5
/**
 * Share of the interior that is pure white.
 *
 * Route badges are rings around a NUMBER, so their middles are part white and
 * this separates them — but only mostly. A marker whose label crowds it, or
 * whose ring is thick for its radius, scores the same, and splitting the two
 * lists on it misfiled about one marker in seven. So the number is recorded and
 * nothing is split on it: the naming pass tells a badge from a world instantly,
 * because a badge has a number where a name should be.
 */
const WHITE = 225
/** Directions sampled around a candidate centre. */
const RAYS = 16
/** How far a ray's hit may sit from the mean radius before it is not a circle. */
const SLOP = env('DOTS_SLOP', 2.6)
/** Rays allowed to disagree — a lane can bury one, a label can graze another. */
const MISSES = env('DOTS_MISSES', 2)

const argv = process.argv.slice(2)
const debug = argv.includes('--debug')
const ri = argv.indexOf('--region')
const region = ri >= 0 ? argv.slice(ri + 1, ri + 5).map(Number) : null

const g = JSON.parse(readFileSync(join(OUT, 'plate-grid.json'), 'utf8'))
const T = makeTransform(g, ORIGIN)

let box = { left: 0, top: 0, width: g.W, height: g.H }
if (region) {
  const a = T.gridToPixel(region[0], region[1])
  const b = T.gridToPixel(region[2], region[3])
  box = {
    left: Math.max(0, Math.round(a.px)),
    top: Math.max(0, Math.round(a.py)),
    width: Math.round(b.px - a.px),
    height: Math.round(b.py - a.py),
  }
  box.width = Math.min(g.W - box.left, box.width)
  box.height = Math.min(g.H - box.top, box.height)
}

const W = box.width
const H = box.height
const rgb = await sharp(PLATE).extract(box).removeAlpha().raw().toBuffer()

const lum = new Uint8Array(W * H)
for (let i = 0, p = 0; i < lum.length; i++, p += 3) {
  lum[i] = (rgb[p] * 77 + rgb[p + 1] * 150 + rgb[p + 2] * 29) >> 8
}
const bright = (x, y) => x >= 0 && x < W && y >= 0 && y < H && lum[y * W + x] >= BRIGHT

// -- prune: distance to the next white pixel, left and right ------------------

const right = new Int16Array(W * H)
const left = new Int16Array(W * H)
const FAR = 32000
for (let y = 0; y < H; y++) {
  const row = y * W
  let d = FAR
  for (let x = W - 1; x >= 0; x--) {
    d = lum[row + x] >= BRIGHT ? 0 : Math.min(FAR, d + 1)
    right[row + x] = d
  }
  d = FAR
  for (let x = 0; x < W; x++) {
    d = lum[row + x] >= BRIGHT ? 0 : Math.min(FAR, d + 1)
    left[row + x] = d
  }
}

// -- radial test on the survivors --------------------------------------------

const COS = new Float64Array(RAYS)
const SIN = new Float64Array(RAYS)
for (let i = 0; i < RAYS; i++) {
  const a = (i / RAYS) * Math.PI * 2
  COS[i] = Math.cos(a)
  SIN[i] = Math.sin(a)
}

/** First white pixel along a ray, or -1 within the allowed range. */
function rayHit(cx, cy, dx, dy, rMax) {
  for (let t = MIN_R - 1; t <= rMax; t += 0.5) {
    if (bright(Math.round(cx + dx * t), Math.round(cy + dy * t))) return t
  }
  return -1
}

const hits = []
for (let y = 0; y < H; y++) {
  const row = y * W
  for (let x = 0; x < W; x++) {
    const i = row + x
    if (lum[i] >= BRIGHT) continue
    const rr = right[i]
    const rl = left[i]
    if (rr < MIN_R || rr > MAX_R) continue
    // Horizontal symmetry first: one comparison kills almost everything.
    if (Math.abs(rl - rr) > SLOP) continue

    const guess = (rl + rr) / 2
    let sum = 0, n = 0, miss = 0
    const dist = new Float64Array(RAYS)
    for (let k = 0; k < RAYS; k++) {
      const t = rayHit(x, y, COS[k], SIN[k], guess + SLOP + 1)
      if (t < 0) { miss++; dist[k] = -1; continue }
      dist[k] = t
      sum += t
      n++
    }
    if (miss > MISSES || n < RAYS - MISSES) continue
    const mean = sum / n
    if (mean < MIN_R || mean > MAX_R) continue
    let bad = 0, err = 0
    for (let k = 0; k < RAYS; k++) {
      if (dist[k] < 0) continue
      const e = Math.abs(dist[k] - mean)
      err += e
      if (e > SLOP) bad++
    }
    if (bad + miss > MISSES) continue
    hits.push({ x, y, r: mean, score: RAYS - (bad + miss) - err / RAYS })
  }
}

// -- non-maximum suppression --------------------------------------------------

hits.sort((a, b) => b.score - a.score)
const taken = []
const claimed = new Uint8Array(W * H)
for (const h of hits) {
  if (claimed[h.y * W + h.x]) continue
  taken.push(h)
  const rad = Math.ceil(h.r)
  for (let dy = -rad; dy <= rad; dy++) {
    const yy = h.y + dy
    if (yy < 0 || yy >= H) continue
    for (let dx = -rad; dx <= rad; dx++) {
      const xx = h.x + dx
      if (xx < 0 || xx >= W) continue
      claimed[yy * W + xx] = 1
    }
  }
}

// -- classify -----------------------------------------------------------------

const dots = []
let rejected = 0
for (const h of taken) {
  const hr = Math.max(1, h.r * 0.6)
  let ir = 0, ig = 0, ib = 0, m = 0, dirt = 0
  for (let dy = -Math.floor(hr); dy <= hr; dy++) {
    for (let dx = -Math.floor(hr); dx <= hr; dx++) {
      if (dx * dx + dy * dy > hr * hr) continue
      const xi = h.x + dx, yi = h.y + dy
      if (xi < 0 || xi >= W || yi < 0 || yi >= H) continue
      const k = yi * W + xi
      m++
      if (lum[k] >= WHITE) dirt++
      const p = k * 3
      ir += rgb[p]; ig += rgb[p + 1]; ib += rgb[p + 2]
    }
  }
  if (!m) continue
  ir /= m; ig /= m; ib /= m

  // The paper around the marker. Bright pixels are skipped so the ring itself,
  // a passing lane and the label text cannot pollute the background estimate.
  let br = 0, bg2 = 0, bb = 0, bn = 0
  const o0 = h.r * BG_INNER, o1 = h.r * BG_OUTER
  for (let dy = -Math.ceil(o1); dy <= o1; dy++) {
    for (let dx = -Math.ceil(o1); dx <= o1; dx++) {
      const dd = dx * dx + dy * dy
      if (dd < o0 * o0 || dd > o1 * o1) continue
      const xi = h.x + dx, yi = h.y + dy
      if (xi < 0 || xi >= W || yi < 0 || yi >= H) continue
      const k = yi * W + xi
      if (lum[k] >= BRIGHT) continue
      const p = k * 3
      br += rgb[p]; bg2 += rgb[p + 1]; bb += rgb[p + 2]; bn++
    }
  }
  if (!bn) { rejected++; continue }
  br /= bn; bg2 /= bn; bb /= bn

  const contrast = Math.hypot(ir - br, ig - bg2, ib - bb)
  // Interior indistinguishable from the paper, so there is no disc — a letter
  // that happened to be round.
  if (contrast < CONTRAST) { rejected++; continue }

  const px = box.left + h.x
  const py = box.top + h.y
  const { gx, gy } = T.toGrid(px, py)
  const rec = {
    px: +px.toFixed(1),
    py: +py.toFixed(1),
    gx: +gx.toFixed(4),
    gy: +gy.toFixed(4),
    ref: T.pixelToRef(px, py),
    r: +h.r.toFixed(1),
    // Bigger disc = the plate's own emphasis. Set once the run is done, when the
    // whole population's radius distribution is known.
    notable: false,
    contrast: +contrast.toFixed(1),
    /** High means "probably a numbered route badge, not a world". */
    white: +(dirt / m).toFixed(2),
    rgb: [Math.round(ir), Math.round(ig), Math.round(ib)],
    bg: [Math.round(br), Math.round(bg2), Math.round(bb)],
  }
  dots.push(rec)
}

// The plate draws worlds it wants to emphasise at a larger radius, in a handful
// of discrete sizes. Which size is "the ordinary one" is a property of the whole
// population, so it is decided here rather than per marker.
const radii = dots.map((d) => d.r).sort((a, b) => a - b)
const median = radii[radii.length >> 1] ?? 0
for (const d of dots) d.notable = d.r > median + 0.9

// Reading order: top-to-bottom in bands, left-to-right inside a band.
dots.sort((a, b) => (a.gy | 0) - (b.gy | 0) || a.gx - b.gx)

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })
writeFileSync(
  join(OUT, region ? 'dots-region.json' : 'dots-candidates.json'),
  JSON.stringify({ source: g.source, box, count: dots.length, dots }, null, 1),
)

console.log(
  `${hits.length} radial hits → ${taken.length} circles → ${dots.length} markers ` +
  `(${dots.filter((d) => d.notable).length} notable, ${dots.filter((d) => d.white > 0.1).length} maybe route badges), ` +
  `${rejected} low-contrast rejected`,
)
const bySize = {}
for (const d of dots) bySize[Math.round(d.r * 2)] = (bySize[Math.round(d.r * 2)] || 0) + 1
console.log('diameters', Object.entries(bySize).sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}px:${v}`).join(' '))

if (debug) {
  const marks = dots
    .map((d) => {
      const x = Math.round(d.px - box.left)
      const y = Math.round(d.py - box.top)
      const stroke = d.white > 0.1 ? '#ffcc00' : d.notable ? '#ff3b30' : '#00ff88'
      return `<circle cx="${x}" cy="${y}" r="${(d.r + 4).toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="1.5"/>`
    })
    .join('')
  const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${marks}</svg>`)
  const dir = join(OUT, 'tiles')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  await sharp(PLATE).extract(box).composite([{ input: svg, top: 0, left: 0 }]).png().toFile(join(dir, '_dots-debug.png'))
  console.log('→ trace/tiles/_dots-debug.png')
}
