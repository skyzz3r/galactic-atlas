/**
 * Step 3 of the trace: lift the printed region boundaries off the plate.
 *
 * Run: node scripts/trace/regions.mjs [--debug]
 * Writes: trace/regions.json (+ trace/tiles/_regions-debug.png with --debug)
 *
 * This plate does not FILL its regions — it draws each boundary as a thin,
 * slightly-lighter coloured curve around the core, plus one big translucent blue
 * shape for the galaxy proper. So the trace is a ray cast: from the galactic
 * centre, walk outward along each bearing and record every light ridge crossed.
 *
 * Classifying those ridges by colour does not work. The strokes are semi
 * transparent over a background that runs from brown at the core to near black
 * at the rim, so the same ring is a different colour at different bearings, and
 * three of the six are within a few degrees of hue of each other anyway.
 *
 * What IS reliable is that the rings are nested, roughly circular and never
 * cross. So they are TRACKED instead: seed at the bearing where the ridge set is
 * cleanest, then walk around the circle taking, for each ring, the ridge nearest
 * to where that ring was one step ago. A ring that vanishes behind a label or a
 * cluster of worlds is interpolated across. That is a standard curve
 * continuation, and it does not care what colour the ink is.
 */
import sharp from 'sharp'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeTransform, ORIGIN } from './grid.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PLATE = join(ROOT, 'star_wars___map_of_the_galaxy__cropped.jpg')
const OUT = join(ROOT, 'trace')

/** Bearings sampled around the core. */
const BEARINGS = 720
/** Radial search window, in grid units. The blue outline is traced separately. */
const R0 = 0.8
const R1 = 5.5
/**
 * A boundary stroke is a light ridge; this is how far it stands out.
 *
 * Set high on purpose. The core bulge is bright mottled cloud that throws ridges
 * of prominence ~25 all over the inner two cells, and at first those swamped the
 * seed — it locked onto six patches of nebula at r≈1 and tracked those all the
 * way round. Measured on a clean bearing the six real rings come in at 71–102,
 * with nothing else above 60, so this cut is wide of both populations.
 */
const PROM = 55
/** Neutral ridges are grid rules and hyperlanes, not region boundaries. */
const MIN_CHROMA = 16
/** How far a ring may move between adjacent bearings, in grid units. */
const STEP = 0.11

/**
 * The shells the plate names, innermost first, with the boundary each one ends
 * at. "Outer Rim" is not in this list: its edge is the blue galaxy outline,
 * which is a filled shape and is traced separately.
 */
const SHELLS = ['Deep Core', 'Core', 'Colonies', 'Inner Rim', 'Expansion Region', 'Mid Rim']

/** The galaxy-proper overlay: a strong blue that nothing else on the plate wears. */
const isGalaxyBlue = (r, g, b) => b - r > 55 && b > 120 && g > r && b - g > 20

const debug = process.argv.includes('--debug')
const g = JSON.parse(readFileSync(join(OUT, 'plate-grid.json'), 'utf8'))
const T = makeTransform(g, ORIGIN)
const px = await sharp(PLATE).removeAlpha().raw().toBuffer()

const centre = T.gridToPixel(ORIGIN.cx, ORIGIN.cy)
const CELL = (g.colCell + g.rowCell) / 2
const at = (x, y) => {
  if (x < 0 || x >= g.W || y < 0 || y >= g.H) return null
  const p = (y * g.W + x) * 3
  return [px[p], px[p + 1], px[p + 2]]
}

// -- ridges along every bearing ----------------------------------------------

/** Radii (grid units) of the light ridges crossed along one bearing. */
function ridgesAlong(a) {
  const ca = Math.cos(a), sa = Math.sin(a)
  const t0 = Math.round(R0 * CELL), t1 = Math.round(R1 * CELL)
  const L = new Float64Array(t1 - t0 + 1)
  const C = new Float64Array(t1 - t0 + 1)
  for (let t = t0; t <= t1; t++) {
    const c = at(Math.round(centre.px + ca * t), Math.round(centre.py + sa * t))
    if (!c) { L[t - t0] = -1; continue }
    L[t - t0] = (c[0] * 77 + c[1] * 150 + c[2] * 29) / 256
    C[t - t0] = Math.max(...c) - Math.min(...c)
  }

  const out = []
  const win = 6
  for (let i = win; i < L.length - win; i++) {
    if (L[i] < 0) continue
    let peak = true
    for (let k = -2; k <= 2; k++) if (L[i + k] > L[i]) { peak = false; break }
    if (!peak) continue
    let lo = Infinity
    for (let k = -win; k <= win; k++) if (k && L[i + k] >= 0) lo = Math.min(lo, L[i + k])
    if (L[i] - lo < PROM || C[i] < MIN_CHROMA) continue
    out.push({ r: (i + t0) / CELL, L: L[i], prom: L[i] - lo })
    i += 2
  }
  return out
}

const ridges = []
for (let b = 0; b < BEARINGS; b++) ridges.push(ridgesAlong((b / BEARINGS) * Math.PI * 2))

// -- seed: the bearing whose ridge set is cleanest ----------------------------

/**
 * Where the six rings cross due west, read off the plate.
 *
 * Tracking needs a starting truth, and choosing it automatically does not work:
 * scored on ridge strength and spread the search picks whichever bearing has six
 * confident ridges, which is routinely a bearing that misses two real rings and
 * counts two labels instead — and once the seed is wrong every ring is wrong all
 * the way round. Due west is the cleanest line on the plate (no dense label
 * field, no lane bundle), these are its six crossings measured there, and they
 * were checked against a magnified crop of that strip before being written down.
 */
const SEED_BEARING = 180
const SEED_RADII = [1.04, 1.54, 2.4, 3.07, 3.39, 4.05]

const seed = Math.round((SEED_BEARING / 360) * BEARINGS) % BEARINGS
const seedRidges = SEED_RADII.map((want) => {
  let best = null, bestD = 0.18
  for (const x of ridges[seed]) {
    const d = Math.abs(x.r - want)
    if (d < bestD) { bestD = d; best = x }
  }
  return best ?? { r: want, prom: 0 }
})
const missed = seedRidges.filter((x) => x.prom === 0).length
if (missed) console.warn(`${missed} seed ring(s) not found as ridges; using the measured radius`)
console.log(`seed bearing ${((seed / BEARINGS) * 360).toFixed(0)}° → ${seedRidges.map((x) => x.r.toFixed(2)).join(', ')}`)
if (seedRidges.length < SHELLS.length) {
  console.warn(`only ${seedRidges.length} rings at the seed; expected ${SHELLS.length}`)
}

// -- track each ring around the circle ----------------------------------------

const NB = BEARINGS
const track = seedRidges.map(() => new Float64Array(NB).fill(-1))

for (const dir of [1, -1]) {
  const last = seedRidges.map((x) => x.r)
  for (let s = 0; s <= NB; s++) {
    const b = ((seed + dir * s) % NB + NB) % NB
    const rs = ridges[b]
    for (let k = 0; k < last.length; k++) {
      let best = -1, bestD = STEP * (1 + s * 0.002)
      for (const x of rs) {
        // Never let a ring cross the ones beside it.
        if (k > 0 && x.r <= last[k - 1] + 0.04) continue
        if (k < last.length - 1 && last[k + 1] > 0 && x.r >= last[k + 1] - 0.04) continue
        const d = Math.abs(x.r - last[k])
        if (d < bestD) { bestD = d; best = x.r }
      }
      if (best > 0) {
        last[k] = best
        if (track[k][b] < 0) track[k][b] = best
      }
    }
  }
}

// -- close the gaps and smooth -------------------------------------------------

/**
 * Fill the bearings where a ring was lost, then smooth.
 *
 * The window widens for the inner rings on purpose. They are small, they are
 * near-circular on the plate, and they run through the one part of the map where
 * the ink is buried under overlapping worlds and labels — so their samples are
 * the noisiest and their true shape is the simplest. A wide box over a small
 * circle is an ellipse fit by another name.
 */
function repair(arr, w = 9) {
  const known = [...arr].map((v) => v > 0)
  if (!known.some(Boolean)) return null
  for (let b = 0; b < NB; b++) {
    if (known[b]) continue
    let lo = 1, hi = 1
    while (!known[(b - lo + NB * 2) % NB] && lo < NB) lo++
    while (!known[(b + hi) % NB] && hi < NB) hi++
    const a = arr[(b - lo + NB * 2) % NB], c = arr[(b + hi) % NB]
    arr[b] = a + ((c - a) * lo) / (lo + hi)
  }
  const src = Float64Array.from(arr)
  for (let b = 0; b < NB; b++) {
    let s = 0
    for (let k = -w; k <= w; k++) s += src[(b + k + NB * 2) % NB]
    arr[b] = s / (2 * w + 1)
  }
  return arr
}

const shapes = []
let inner = null
for (let k = 0; k < track.length; k++) {
  const got = [...track[k]].filter((v) => v > 0).length
  const r = repair(track[k], Math.max(9, 45 - k * 7))
  if (!r) continue
  // Tracking keeps the rings apart bearing by bearing, but each is then smoothed
  // on its own with a different window, and two neighbours smoothed differently
  // can cross where they run close. Nesting is a property of what the plate
  // draws, so it is restored here rather than left to the smoothing to preserve.
  if (inner) for (let b = 0; b < NB; b++) r[b] = Math.max(r[b], inner[b] + 0.03)
  inner = Float64Array.from(r)
  const ring = []
  for (let b = 0; b < NB; b += 2) {
    const a = (b / NB) * Math.PI * 2
    const gx = ORIGIN.cx + Math.cos(a) * r[b]
    const gy = ORIGIN.cy + Math.sin(a) * r[b]
    const s = T.toScene(gx, gy)
    ring.push(s.x, s.z)
  }
  shapes.push({ name: SHELLS[k], ring, traced: +(got / NB).toFixed(2) })
  console.log(`${SHELLS[k].padEnd(18)} traced ${((got / NB) * 100).toFixed(0)}% of bearings, r ${Math.min(...r).toFixed(2)}–${Math.max(...r).toFixed(2)} cells`)
}

// -- the galaxy outline -------------------------------------------------------

/**
 * The Outer Rim is the blue overlay, so it is found by colour rather than by
 * ridge: walk each bearing from the outside in and stop at the last pixel that
 * is still the overlay's blue.
 */
const outer = new Float64Array(NB).fill(-1)
for (let b = 0; b < NB; b++) {
  const a = (b / NB) * Math.PI * 2
  const ca = Math.cos(a), sa = Math.sin(a)
  for (let t = Math.round(11 * CELL); t > Math.round(1.5 * CELL); t--) {
    const c = at(Math.round(centre.px + ca * t), Math.round(centre.py + sa * t))
    if (!c || !isGalaxyBlue(c[0], c[1], c[2])) continue
    // Require a little depth so a stray blue pixel does not set the edge.
    let run = 0
    for (let k = 0; k < 6; k++) {
      const q = at(Math.round(centre.px + ca * (t - k)), Math.round(centre.py + sa * (t - k)))
      if (q && isGalaxyBlue(q[0], q[1], q[2])) run++
    }
    if (run >= 4) { outer[b] = t / CELL; break }
  }
}
const gotOuter = [...outer].filter((v) => v > 0).length
if (gotOuter > NB * 0.3) {
  const r = repair(outer)
  const ring = []
  for (let b = 0; b < NB; b += 2) {
    const a = (b / NB) * Math.PI * 2
    const s = T.toScene(ORIGIN.cx + Math.cos(a) * r[b], ORIGIN.cy + Math.sin(a) * r[b])
    ring.push(s.x, s.z)
  }
  shapes.push({ name: 'Outer Rim', ring, traced: +(gotOuter / NB).toFixed(2) })
  console.log(`Outer Rim         traced ${((gotOuter / NB) * 100).toFixed(0)}% of bearings, r ${Math.min(...r).toFixed(2)}–${Math.max(...r).toFixed(2)} cells`)
}

// -- named areas the plate labels but does not outline -------------------------

const ANNOTATIONS = [
  { label: 'Unknown Regions', grid: 'F-11' },
  { label: 'Wild Space', grid: 'D-17' },
  { label: 'Corporate Sector', grid: 'S-3' },
  { label: 'Hutt Space', grid: 'Q-11' },
  { label: 'Bothan Space', grid: 'Q-13' },
]
const annotations = ANNOTATIONS.map((a) => {
  const [c, r] = a.grid.split('-')
  const gx = c.charCodeAt(0) - 67 + 0.5
  const s = T.toScene(gx, +r + 0.5)
  return { label: a.label, grid: a.grid, x: s.x, z: s.z }
})

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'regions.json'), JSON.stringify({ shapes, annotations }, null, 1))
console.log(`\n${shapes.length} region boundaries → trace/regions.json`)

if (debug) {
  const colors = ['#ffd28a', '#ffab5e', '#ff7a5e', '#e06ea0', '#9d6ecf', '#5e8ede', '#3fd0ff']
  const paths = shapes
    .map((s, i) => {
      const pts = []
      for (let k = 0; k < s.ring.length; k += 2) {
        const gx = ORIGIN.cx + s.ring[k] / ORIGIN.unit
        const gy = ORIGIN.cy + s.ring[k + 1] / ORIGIN.unit
        const p = T.gridToPixel(gx, gy)
        pts.push(`${p.px.toFixed(0)},${p.py.toFixed(0)}`)
      }
      return `<polygon points="${pts.join(' ')}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="6"/>`
    })
    .join('')
  const svg = Buffer.from(`<svg width="${g.W}" height="${g.H}" xmlns="http://www.w3.org/2000/svg">${paths}</svg>`)
  const dir = join(OUT, 'tiles')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  // Composite at full size first, then downscale: sharp applies resize before
  // composite in one pipeline, which leaves the overlay bigger than the canvas.
  const flat = await sharp(PLATE).composite([{ input: svg, top: 0, left: 0 }]).png().toBuffer()
  await sharp(flat).resize(1500).png().toFile(join(dir, '_regions-debug.png'))
  console.log('→ trace/tiles/_regions-debug.png')
}
