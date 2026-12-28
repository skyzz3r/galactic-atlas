/**
 * Builds public/data/* from the crowd-sourced Legends galactic survey
 * (github.com/parzivail/SWGalacticMap, 5,444 planets) plus hyperspace-route
 * waypoints read live from Wookieepedia.
 *
 * Run: npm run build-data
 * Everything it writes is committed data — the app never needs the network to boot.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const RAW = join(ROOT, 'raw-planets.json')
const SRC = 'https://raw.githubusercontent.com/parzivail/SWGalacticMap/master/planets.json'
const OUT = join(ROOT, 'public', 'data')
const IMG = join(ROOT, 'public', 'img')

/** Scene units per galactic grid square. Galaxy ends up ~210 units across. */
const UNIT = 10

/**
 * The reference plate, and the printed grid IT uses.
 *
 * This image carries the standard galactic grid drawn on it, which is what makes
 * a measured fit possible: find the printed lines, and the plate can be placed so
 * its grid and the survey's grid are the same lines. Swap the file and the two
 * constants below and the fit re-solves itself.
 */
const PLATE_FILE = 'star_wars___map_of_the_galaxy__cropped.jpg'
const PLATE_ORIGIN = { column: 'A', row: 1 }

/** The survey's X=0 is column "C" of that same standard grid. */
const SURVEY_FIRST_COLUMN = 'C'

/** Major super-hyperroutes. Waypoints come from each page's planet links. */
const ROUTES = [
  'Corellian Run',
  'Perlemian Trade Route',
  'Hydian Way',
  'Corellian Trade Spine',
  'Rimma Trade Route',
  'Namadii Corridor',
  'Braxant Run',
  'Triellus Trade Route',
]

/** The eight concentric regions get their own hue; everything else folds to Other. */
const NAMED_REGIONS = [
  'Deep Core',
  'Core',
  'Colonies',
  'Inner Rim Territories',
  'Expansion Region',
  'Mid Rim Territories',
  'Outer Rim Territories',
  'Wild Space',
]

/** The shells the atlas draws as filled shapes, innermost first. */
const SHELLS = NAMED_REGIONS.slice(0, 7)

/**
 * Named areas the atlas prints as a label with no boundary, because the survey
 * has no planets carrying them as a Region. Grid references read off the plate.
 */
const ANNOTATIONS = [
  { label: 'Unknown Regions', grid: 'F-11' },
  { label: 'Wild Space', grid: 'D-17' },
  { label: 'Corporate Sector', grid: 'S-3' },
  { label: 'Hutt Space', grid: 'Q-11' },
  { label: 'Bothan Space', grid: 'Q-13' },
]

const mkdirp = (d) => { if (!existsSync(d)) mkdirSync(d, { recursive: true }) }

async function raw() {
  if (existsSync(RAW)) return JSON.parse(readFileSync(RAW, 'utf8'))
  console.log('fetching', SRC)
  const j = await (await fetch(SRC)).json()
  writeFileSync(RAW, JSON.stringify(j))
  return j
}

const FIRST = SURVEY_FIRST_COLUMN.charCodeAt(0)
const gridLetter = (x) => String.fromCharCode(FIRST + x)

/**
 * Notability drives point size and which labels survive zoom culling.
 * The survey has no popularity field, so we infer it: a planet with an
 * image, a named sun and physical stats is a documented world.
 */
function notability(p) {
  let n = 0
  if (p.Image) n += 3
  if (p.SunName) n += 1
  if (p.Diameter) n += 2
  if (p.Moons) n += 1
  if (p.LengthDay) n += 1
  return n
}

async function routeWaypoints(name, byName) {
  const u = `https://starwars.fandom.com/api.php?action=parse&page=${encodeURIComponent(name)}&prop=links&format=json&redirects=1&origin=*`
  const j = await (await fetch(u)).json()
  const pts = (j.parse?.links || [])
    .map((l) => l['*'])
    .filter((n) => byName.has(n))
    .map((n) => byName.get(n))
  if (pts.length < 3) return []

  // The links come in page order, which is not route order, and a route article
  // also links worlds that are merely MENTIONED rather than on the lane.
  //
  // Nearest-neighbour chaining was the obvious fix and the wrong one: with a few
  // off-lane stops it doubles back across the galaxy and draws a knot. A
  // hyperlane is long and thin, so its own principal axis is a far better model
  // — project every stop onto that axis to get the order, and drop the ones
  // sitting too far off it to be on the lane at all.
  const n = pts.length
  const mx = pts.reduce((s, p) => s + p.x, 0) / n
  const mz = pts.reduce((s, p) => s + p.z, 0) / n
  let sxx = 0, szz = 0, sxz = 0
  for (const p of pts) {
    sxx += (p.x - mx) ** 2
    szz += (p.z - mz) ** 2
    sxz += (p.x - mx) * (p.z - mz)
  }
  // Principal eigenvector of the 2x2 covariance, closed form.
  const theta = 0.5 * Math.atan2(2 * sxz, sxx - szz)
  const ax = Math.cos(theta), az = Math.sin(theta)

  const along = (p) => (p.x - mx) * ax + (p.z - mz) * az
  const off = (p) => Math.abs(-(p.x - mx) * az + (p.z - mz) * ax)

  const spread = pts.map(off).sort((a, b) => a - b)
  const median = spread[spread.length >> 1]
  // Generous: real lanes bow, so this only removes worlds that are nowhere near.
  const limit = Math.max(22, median * 3)
  const kept = pts.filter((p) => off(p) <= limit)
  if (kept.length < 2) return []

  // Seed with the axis order — right for the radial lanes, and a good start for
  // the rest — then straighten it with 2-opt. A lane that visibly crosses itself
  // is always longer than the same lane with that pair of segments reversed, so
  // 2-opt removes exactly the knots that make an auto-ordered route look wrong.
  // At ≤40 stops this converges in microseconds.
  kept.sort((a, b) => along(a) - along(b))
  twoOpt(kept)

  // Coreward end first, so lanes are drawn outward from the Core consistently.
  const first = kept[0], last = kept[kept.length - 1]
  if (first.x ** 2 + first.z ** 2 > last.x ** 2 + last.z ** 2) kept.reverse()

  const dropped = pts.length - kept.length
  if (dropped) console.log(`  ${name}: dropped ${dropped} off-axis stop(s)`)
  return kept.map((p) => p.name)
}

const seg = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

/** Shorten an OPEN path in place by reversing crossing sub-paths. */
function twoOpt(path) {
  const len = (p) => p.reduce((s, _, i) => (i ? s + seg(p[i - 1], p[i]) : 0), 0)
  for (let pass = 0; pass < 40; pass++) {
    let improved = false
    for (let i = 0; i < path.length - 2; i++) {
      for (let k = i + 2; k < path.length; k++) {
        // Only the two touched joins change; compare them rather than the
        // whole path, so a pass is O(n²) segment tests and not O(n³).
        const before = seg(path[i], path[i + 1]) + (k + 1 < path.length ? seg(path[k], path[k + 1]) : 0)
        const after = seg(path[i], path[k]) + (k + 1 < path.length ? seg(path[i + 1], path[k + 1]) : 0)
        if (after + 1e-9 < before) {
          for (let a = i + 1, b = k; a < b; a++, b--) [path[a], path[b]] = [path[b], path[a]]
          improved = true
        }
      }
    }
    if (!improved) break
  }
  return len(path)
}

// -- region shapes ----------------------------------------------------------

const BINS = 144
const TAU = Math.PI * 2

function fillGaps(r) {
  const has = [...r].map((v) => v > 0)
  if (!has.some(Boolean)) return
  for (let b = 0; b < BINS; b++) {
    if (has[b]) continue
    let lo = 1, hi = 1
    while (!has[(b - lo + BINS * 2) % BINS]) lo++
    while (!has[(b + hi) % BINS]) hi++
    const a = r[(b - lo + BINS * 2) % BINS], c = r[(b + hi) % BINS]
    r[b] = a + ((c - a) * lo) / (lo + hi)
  }
}

/** Circular max filter. Rounds a boundary OUT over the sparse bearings instead
 *  of cutting the corner, which is what keeps the shells from ending up as a
 *  starburst of single-world spikes. */
function dilate(r, w) {
  const src = Float64Array.from(r)
  const h = w >> 1
  for (let b = 0; b < BINS; b++) {
    let m = 0
    for (let k = -h; k <= h; k++) m = Math.max(m, src[(b + k + BINS * 2) % BINS])
    r[b] = m
  }
}

/** Circular box blur — the boundary is a drawn line, not a data series. */
function smooth(r, w) {
  const src = Float64Array.from(r)
  const h = w >> 1
  for (let b = 0; b < BINS; b++) {
    let s = 0
    for (let k = -h; k <= h; k++) s += src[(b + k + BINS * 2) % BINS]
    r[b] = s / (2 * h + 1)
  }
}

/**
 * The concentric region boundaries the atlas draws.
 *
 * The regions are shells measured outward from the core, so a boundary is a
 * radius as a function of bearing — not a hull. Each shell's outer edge is taken
 * over every world at or inside it (cumulative), which makes the shapes nest by
 * construction instead of by luck.
 *
 * The boundary has to be both smooth and honest, which is a morphological
 * closing: dilate the per-bearing extent over a wide arc, then blur it. Dilation
 * first is the whole trick — it rounds the outline OUTWARD over the bearings
 * where the shell happens to be sparse, so every world stays inside, where
 * blurring a raw extent cuts the corner and leaves a tenth of the region outside
 * its own fill. Lifting the blurred curve back over each world instead gives a
 * starburst: one distant world becomes one spike. The shell's own farthest 0.5%
 * is trimmed first so a couple of strays cannot inflate the whole arc.
 */
function regionShapes(planets) {
  const prev = new Float64Array(BINS)
  const inside = new Set()
  const out = []
  const radii = []
  const bin = (p) => Math.floor((((Math.atan2(p.z, p.x) + TAU) % TAU) / TAU) * BINS) % BINS

  for (const name of SHELLS) {
    inside.add(name)
    const mine = planets.filter((p) => inside.has(p.region))
    const sorted = mine.map((p) => Math.hypot(p.x, p.z)).sort((a, b) => a - b)
    const cap = sorted[Math.floor(0.995 * (sorted.length - 1))]

    const peak = new Float64Array(BINS)
    for (const p of mine) {
      const rr = Math.min(Math.hypot(p.x, p.z), cap)
      const b = bin(p)
      if (rr > peak[b]) peak[b] = rr
    }

    const r = Float64Array.from(peak)
    fillGaps(r)
    dilate(r, 17)
    smooth(r, 13)
    // Clear of the shell inside it, and clear of its own outermost worlds.
    for (let b = 0; b < BINS; b++) r[b] = Math.max(r[b] * 1.02, prev[b] + 2.2)

    const ring = []
    for (let b = 0; b < BINS; b++) {
      const a = (b / BINS) * TAU
      ring.push(+(Math.cos(a) * r[b]).toFixed(2), +(Math.sin(a) * r[b]).toFixed(2))
    }
    out.push({ name, ring, label: [0, 0] })
    radii.push(Float64Array.from(r))
    prev.set(r)
  }

  // The labels run outward along one bearing. WHICH bearing has to be measured,
  // not assumed: these shells are pinched on the side facing the Unknown
  // Regions, and the plate's own up-and-left label ray fired at this data stacks
  // all seven chips inside twenty units of the core. Search the coreward-to-
  // south half — a chip stack that runs DOWN the screen needs only its own line
  // height to clear the one above it, where a stack running sideways needs a
  // whole label width — and take the bearing where the shells are furthest
  // apart.
  let bestBin = 0, bestGap = -1
  for (let b = 0; b < BINS; b++) {
    const a = (b / BINS) * TAU
    if (Math.sin(a) < 0.7) continue
    let gap = radii[0][b]
    for (let k = 1; k < radii.length; k++) gap = Math.min(gap, radii[k][b] - radii[k - 1][b])
    if (gap > bestGap) { bestGap = gap; bestBin = b }
  }
  const la = (bestBin / BINS) * TAU
  console.log(`region labels at bearing ${((la * 180) / Math.PI).toFixed(0)}°, min shell gap ${bestGap.toFixed(1)}u`)
  for (let k = 0; k < out.length; k++) {
    const lr = ((k ? radii[k - 1][bestBin] : 0) + radii[k][bestBin]) / 2
    out[k].label = [+(Math.cos(la) * lr).toFixed(2), +(Math.sin(la) * lr).toFixed(2)]
  }
  return out
}

// -- plate ------------------------------------------------------------------

/**
 * Find the printed grid lines along one axis.
 *
 * A grid line is brighter than the pixels a few columns either side, all the way
 * down its length — a local-contrast ridge. Scoring it that way cancels the
 * galaxy underneath, which is far brighter than the line but varies slowly.
 */
function ridgeScores(N, M, at, gap) {
  const s = new Float64Array(N)
  for (let i = gap; i < N - gap; i++) {
    let acc = 0
    for (let j = 0; j < M; j++) acc += Math.max(0, at(i, j) - 0.5 * (at(i - gap, j) + at(i + gap, j)))
    s[i] = acc / M
  }
  return s
}

function peaksOf(s, minGap) {
  const max = Math.max(...s)
  const out = []
  for (let i = 1; i < s.length - 1; i++) {
    if (s[i] < max * 0.18 || s[i] < s[i - 1] || s[i] < s[i + 1]) continue
    const last = out[out.length - 1]
    if (last && i - last.i < minGap) {
      if (s[i] > last.v) out[out.length - 1] = { i, v: s[i] }
      continue
    }
    out.push({ i, v: s[i] })
  }
  return out
}

/**
 * Fit `p = p0 + index * cell` to detected peaks.
 *
 * Straight least squares is not safe here: the plate has bright features that
 * score as ridges (a nebula edge, the scale-bar box), and one of those dragged
 * the endpoint by a fifth of a cell in testing. So every peak is tried as the
 * lattice phase and the one with the most inliers wins — 23 real lines agree
 * with each other and a stray agrees with nobody — then the inliers are fitted.
 */
function lattice(peaks) {
  if (peaks.length < 4) throw new Error('too few grid lines detected')
  const d = []
  for (let i = 1; i < peaks.length; i++) d.push(peaks[i].i - peaks[i - 1].i)
  d.sort((a, b) => a - b)
  let cell = d[d.length >> 1]
  let first = 0, count = 0, inliers = 0

  for (let round = 0; round < 3; round++) {
    let best = null
    for (const ref of peaks) {
      const tol = cell * 0.12
      const seen = new Map()
      for (const p of peaks) {
        const k = Math.round((p.i - ref.i) / cell)
        if (Math.abs(p.i - (ref.i + k * cell)) > tol) continue
        const cur = seen.get(k)
        if (!cur || p.v > cur.v) seen.set(k, p)
      }
      if (!best || seen.size > best.size) best = seen
    }
    // Refit the cell from the inliers so the next round's tolerance is tighter.
    const pts = [...best].sort((a, b) => a[0] - b[0])
    const n = pts.length
    const mk = pts.reduce((s, [k]) => s + k, 0) / n
    const mv = pts.reduce((s, [, p]) => s + p.i, 0) / n
    let num = 0, den = 0
    for (const [k, p] of pts) { num += (k - mk) * (p.i - mv); den += (k - mk) ** 2 }
    cell = num / den
    // The fit is anchored on an arbitrary inlier index; re-anchor to the lowest
    // detected line so `first` is the outermost printed boundary.
    first = mv - cell * mk + pts[0][0] * cell
    count = pts[n - 1][0] - pts[0][0] + 1
    inliers = n
  }
  return { first, cell, count, inliers }
}

/**
 * Fit the plate to the survey by matching their grids.
 *
 * The plate is an artist's rendering, so there is nothing to invert — but it has
 * the standard galactic grid printed on it, and so does the survey. Measure the
 * printed lines, and the transform that puts column L's boundary on column L's
 * boundary is a two-unknown solve per axis. That is the whole alignment: no
 * eyeballing, and no radial-profile guess about where the core "looks" centred.
 */
async function fitPlate(sharp, file, cx, cy) {
  const { width: W, height: H } = await sharp(file).metadata()
  const data = await sharp(file).greyscale().raw().toBuffer()
  const L = (x, y) => data[y * W + x]

  const cols = lattice(peaksOf(ridgeScores(W, H, (x, y) => L(x, y), 5), 40))
  const rows = lattice(peaksOf(ridgeScores(H, W, (y, x) => L(x, y), 5), 40))
  console.log(`plate grid: ${cols.count - 1} columns × ${rows.count - 1} rows (${cols.inliers}+${rows.inliers} lines fitted, cell ${cols.cell.toFixed(2)}×${rows.cell.toFixed(2)}px)`)

  // Scene x of image pixel px is offsetX + (px/W - 0.5) * sizeX. Setting that
  // equal to (g - cx) * UNIT at every column boundary gives the scale from the
  // px-per-cell and the offset from where boundary g = 0 lands.
  const sizeX = (UNIT * W) / cols.cell
  const sizeZ = (UNIT * H) / rows.cell
  const colShift = SURVEY_FIRST_COLUMN.charCodeAt(0) - PLATE_ORIGIN.column.charCodeAt(0)
  const offsetX = -cx * UNIT - ((cols.first + colShift * cols.cell) / W - 0.5) * sizeX
  const offsetZ = -cy * UNIT - ((rows.first - PLATE_ORIGIN.row * rows.cell) / H - 0.5) * sizeZ

  const sx = (px) => offsetX + (px / W - 0.5) * sizeX
  const sz = (py) => offsetZ + (py / H - 0.5) * sizeZ

  return {
    sizeX: +sizeX.toFixed(3),
    sizeZ: +sizeZ.toFixed(3),
    offsetX: +offsetX.toFixed(3),
    offsetZ: +offsetZ.toFixed(3),
    grid: {
      columns: cols.count - 1,
      rows: rows.count - 1,
      /** First and last printed column letter / row number on the plate. */
      firstColumn: PLATE_ORIGIN.column,
      firstRow: PLATE_ORIGIN.row,
      /**
       * Where the plate's OUTER printed border lands in scene units. This is the
       * claim the fit makes, written down so npm test can check it against where
       * the survey's own grid says those lines are — the whole alignment fails
       * loudly if the line detector picked up a nebula edge instead of a rule.
       */
      extent: {
        x0: +sx(cols.first).toFixed(3),
        x1: +sx(cols.first + (cols.count - 1) * cols.cell).toFixed(3),
        z0: +sz(rows.first).toFixed(3),
        z1: +sz(rows.first + (rows.count - 1) * rows.cell).toFixed(3),
      },
    },
  }
}

// -- main -------------------------------------------------------------------

async function main() {
  mkdirp(OUT); mkdirp(IMG)
  const src = await raw()

  // Origin = centroid of the Deep Core, so the galactic centre sits at 0,0.
  const deep = src.filter((p) => p.Region === 'Deep Core')
  const cx = deep.reduce((s, p) => s + p.X + (p.SubGridX || 0), 0) / deep.length
  const cy = deep.reduce((s, p) => s + p.Y + (p.SubGridY || 0), 0) / deep.length

  const planets = src.map((p, i) => {
    const fx = p.X + (p.SubGridX || 0)
    const fy = p.Y + (p.SubGridY || 0)
    const n = notability(p)
    return {
      id: i,
      name: p.Name,
      // Both axes grow the way the printed atlas reads: column letters left to
      // right, row numbers top to bottom. The camera looks down the +y axis with
      // world -z up the screen, so +z IS down-map — negating it here is what put
      // the survey upside down against the plate.
      x: +((fx - cx) * UNIT).toFixed(3),
      z: +((fy - cy) * UNIT).toFixed(3),
      // Canonical, derived from the machine-readable X/Y. The upstream Coord
      // string cannot be trusted for placement: the survey mixes two column
      // conventions (most records call X=9 "L", a minority call it "I") and
      // sometimes prints row 21 as row 1. X/Y is what the repo documents as
      // machine-readable, so the grid is regenerated from it and the atlas's
      // own string is preserved beside it only where the two disagree.
      grid: `${gridLetter(p.X)}-${p.Y}`,
      gridAtlas: p.Coord && p.Coord !== `${gridLetter(p.X)}-${p.Y}` ? p.Coord : null,
      gx: p.X, gy: p.Y,
      region: NAMED_REGIONS.includes(p.Region) ? p.Region : 'Other',
      rawRegion: p.Region,
      sector: p.Sector || null,
      sun: p.SunName || null,
      suns: p.Suns ?? null,
      moons: p.Moons ?? null,
      position: p.Position ?? null,
      distance: p.Distance ?? null,
      day: p.LengthDay ?? null,
      year: p.LengthYear ?? null,
      diameter: p.Diameter ?? null,
      gravity: p.Gravity ?? null,
      image: p.Image || null,
      note: '',
      n,
      // The default map. The printed atlas plots the charted worlds, not every
      // catalogue entry, and at 5,444 marks the disc is a smear. This is the
      // survey's own documentation depth used as the proxy: a world with an
      // article image, or with enough measured facts to have been surveyed.
      // It is an editable field, so a world can be added to or cut from the
      // default map without touching the pipeline.
      atlas: n >= 3 || !!p.Image,
    }
  })

  const byName = new Map()
  for (const p of planets) if (!byName.has(p.name)) byName.set(p.name, p)

  const routes = []
  for (const name of ROUTES) {
    const stops = await routeWaypoints(name, byName)
    if (stops.length) routes.push({ name, stops })
    console.log(`route ${name}: ${stops.length} stops`)
  }

  const regions = NAMED_REGIONS.concat('Other').map((name) => ({
    name,
    count: planets.filter((p) => p.region === name).length,
  }))

  const shapes = regionShapes(planets)
  const annotations = ANNOTATIONS.map((a) => {
    const [c, r] = a.grid.split('-')
    const gx = c.charCodeAt(0) - FIRST
    return {
      label: a.label,
      grid: a.grid,
      // Cell centre.
      x: +((gx + 0.5 - cx) * UNIT).toFixed(2),
      z: +((+r + 0.5 - cy) * UNIT).toFixed(2),
    }
  })

  // Downscale the reference plate, then measure its printed grid so the art and
  // the coordinates land on the same lines.
  const ref = join(ROOT, PLATE_FILE)
  const dest = join(IMG, 'galaxy_bg.jpg')
  let plate = { sizeX: 233, sizeZ: 219, offsetX: 0, offsetZ: 0 }
  if (existsSync(ref)) {
    try {
      const sharp = (await import('sharp')).default
      await sharp(ref).resize({ width: 3072 }).jpeg({ quality: 84 }).toFile(dest)
      // Measured on the original: the fit is expressed as fractions of the
      // image, so it is resolution-independent and the sharper source measures
      // cleaner.
      plate = await fitPlate(sharp, ref, cx, cy)
      console.log('plate fitted', plate)
    } catch (e) {
      copyFileSync(ref, dest)
      console.log('plate copied at full size, default alignment —', e.message)
    }
  }

  // The grid origin cannot be recovered from a planet record: its x already
  // carries the sub-grid offset, so (gx, x) alone underdetermines the shift.
  // Emit it instead of making the client guess.
  writeFileSync(
    join(OUT, 'meta.json'),
    JSON.stringify({ unit: UNIT, cx, cy, firstColumn: SURVEY_FIRST_COLUMN, plate, shapes, annotations }, null, 2),
  )
  writeFileSync(join(OUT, 'planets.json'), JSON.stringify(planets))
  writeFileSync(join(OUT, 'routes.json'), JSON.stringify(routes, null, 2))
  writeFileSync(join(OUT, 'regions.json'), JSON.stringify(regions, null, 2))

  const bounds = {
    minX: Math.min(...planets.map((p) => p.x)), maxX: Math.max(...planets.map((p) => p.x)),
    minZ: Math.min(...planets.map((p) => p.z)), maxZ: Math.max(...planets.map((p) => p.z)),
  }
  console.log(`${planets.length} planets (${planets.filter((p) => p.atlas).length} charted), ${routes.length} routes`, bounds)
  console.log('grid columns', gridLetter(0), '→', gridLetter(Math.max(...planets.map((p) => p.gx))))
}

main()
