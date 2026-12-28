/**
 * Put every world from the index onto the marker the plate actually drew for it.
 *
 * The index says which worlds are in a cell; the detector says where the markers
 * are. What is missing is which is which — the step the previous attempt got
 * wrong by trying to read 1,500 labels off the artwork.
 *
 * The plate itself says how to do it: every name is printed hard against its
 * marker. So the uncertain part is never *where* a label belongs, only *which
 * name it is* — and that is decided by width, against the handful of candidates
 * the index lists for that cell. Character metrics fitted on the legend predict
 * a name's printed width to 2.7% (metrics.mjs), which is far inside the spread
 * between names.
 *
 * Hence the order here, which is the opposite of the obvious one:
 *
 *   1. group the printed labels in the cell,
 *   2. match LABELS to names by width,
 *   3. give each marker the name of the label set against it.
 *
 * Matching markers to names directly — the first thing tried — fails because it
 * inherits whatever the label→marker pairing got wrong, and in a crowded cell
 * that is most of it.
 *
 * Two things the plate does that have to be handled explicitly:
 *   - one label can serve two worlds ("TATOOINE & MALDO KREIS"), so paired
 *     candidates are offered alongside single ones;
 *   - numbered route badges are drawn as rings and detect as markers, so they
 *     are kept out of the running for a name.
 *
 * Run: node scripts/trace/assign.mjs [--report]  → trace/placements.json
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadPlate, measureLabel, labelStyle } from './glyphs.mjs'
import { makeTransform, ORIGIN } from './grid.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const T = join(ROOT, 'trace')
const report = process.argv.includes('--report')

const L = JSON.parse(readFileSync(join(T, 'labels.json'), 'utf8'))
const gaz = JSON.parse(readFileSync(join(T, 'gazetteer.json'), 'utf8')).entries
const metrics = JSON.parse(readFileSync(join(T, 'metrics.json'), 'utf8'))
const grid = JSON.parse(readFileSync(join(T, 'plate-grid.json'), 'utf8'))

// Ground truth, where it exists: cells read off the artwork by eye rather than
// matched by label width. This is the map's own statement about which caption
// belongs to which dot, so it outranks everything else here.
let truth = new Map()
try {
  const doc = JSON.parse(readFileSync(join(T, 'truth.json'), 'utf8'))
  for (const t of doc.entries) if (t.name) truth.set(`${t.cell}|${t.marker}`, t.name)
} catch { /* not read yet */ }
let truthBadges = new Set()
try {
  const doc = JSON.parse(readFileSync(join(T, 'truth.json'), 'utf8'))
  for (const b of (doc.badges ?? [])) truthBadges.add(`${b.cell}|${b.marker}`)
} catch { /* not read yet */ }
const survey = JSON.parse(readFileSync(join(ROOT, 'raw-planets.json'), 'utf8'))
const tf = makeTransform(grid, ORIGIN)

const key = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const surveyByName = new Map()
for (const p of survey) if (!surveyByName.has(key(p.Name))) surveyByName.set(key(p.Name), p)

const predictIndex = (name) => {
  let t = 0
  for (const c of name.toUpperCase()) t += metrics.width[c] ?? 11
  return t
}

const plate = await loadPlate()

// -- markers, and the distinct labels printed in each cell -------------------

const marks = L.dots.map((d, i) => ({
  i, ref: d.ref, px: d.px, py: d.py, r: d.r, notable: d.notable, white: d.white,
  rgb: d.rgb, box: d.label ?? null,
}))

/** A route badge is a ring drawn around a number, so its middle is part white.
 *  Where a cell has been read by eye, that reading decides instead. */
const isBadge = (m) => truthBadges.has(`${m.ref}|${m.i}`) || (m.white >= 0.08 && !truth.has(`${m.ref}|${m.i}`))

const byCell = new Map()
for (const m of marks) (byCell.get(m.ref) ?? byCell.set(m.ref, []).get(m.ref)).push(m)
const want = new Map()
for (const e of gaz) if (e.cell) (want.get(e.cell) ?? want.set(e.cell, []).get(e.cell)).push(e)

/** Distinct label rectangles among a set of markers, with widths measured. */
function labelsOf(ms) {
  const seen = new Map()
  for (const m of ms) {
    if (!m.box) continue
    const k = `${m.box.x0},${m.box.y0},${m.box.x1},${m.box.y1}`
    if (!seen.has(k)) {
      const st = labelStyle(plate, m.box)
      seen.set(k, { box: m.box, width: measureLabel(plate, m.box).width, style: st.style, capHeight: st.capHeight, near: [] })
    }
    seen.get(k).near.push(m)
  }
  return [...seen.values()]
}

// -- scale: index pixels → map pixels ----------------------------------------

// Fitted separately per label style, on the cells where the index and the
// detector already agree there is exactly one world — so the label's text is
// known without anyone reading it.
const ratios = { white: [], orange: [] }
for (const [cell, names] of want) {
  const ls = labelsOf(byCell.get(cell) ?? [])
  if (names.length === 1 && ls.length === 1) ratios[ls[0].style].push(ls[0].width / predictIndex(names[0].name))
}
const SCALE = {}
for (const k of ['white', 'orange']) {
  const r = ratios[k].sort((a, b) => a - b)
  SCALE[k] = r.length >= 12 ? r[r.length >> 1] : null
}
// Only the white style has enough clean single-name cells to fit directly —
// orange captions are rare and mostly land in crowded cells. So the orange
// scale is derived from the ONE thing measurable on every label on the plate:
// how tall its capitals are. Type scales uniformly, so the ratio of cap heights
// is the ratio of widths, and this rests on thousands of labels instead of four.
const heights = { white: [], orange: [] }
for (const ms of byCell.values()) for (const l of labelsOf(ms)) if (l.capHeight) heights[l.style].push(l.capHeight)
const med = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1] }
const hw = med(heights.white), ho = med(heights.orange)
for (const k of ['white', 'orange']) {
  if (SCALE[k]) continue
  const other = k === 'white' ? 'orange' : 'white'
  SCALE[k] = SCALE[other] * (k === 'orange' ? ho / hw : hw / ho)
}
console.log(`cap height: white ${hw}px (${heights.white.length}), orange ${ho}px (${heights.orange.length})`)
const predict = (name, style) => predictIndex(name) * SCALE[style]
console.log(`scale index→map: white ${SCALE.white.toFixed(4)} (${ratios.white.length} samples), orange ${SCALE.orange.toFixed(4)} (${ratios.orange.length})`)

// -- match labels to names, cell by cell -------------------------------------

const placements = []
const unplaced = []
const spare = []

/** Distance from a label rectangle to a marker centre. */
function gap(box, m) {
  const dx = Math.max(box.x0 - m.px, 0, m.px - box.x1)
  const dy = Math.max(box.y0 - m.py, 0, m.py - box.y1)
  return Math.hypot(dx, dy)
}


/** Optimal assignment, O(n^3). Sizes here are per-cell, so tens at most. */
function hungarian(cost) {
  const n = cost.length, m = cost[0].length
  const u = new Float64Array(n + 1), v = new Float64Array(m + 1)
  const p = new Int32Array(m + 1).fill(-1), way = new Int32Array(m + 1)
  for (let i = 0; i < n; i++) {
    p[m] = i
    let j0 = m
    const minv = new Float64Array(m + 1).fill(Infinity)
    const used = new Uint8Array(m + 1)
    do {
      used[j0] = 1
      const i0 = p[j0]
      let delta = Infinity, j1 = -1
      for (let j = 0; j < m; j++) {
        if (used[j]) continue
        const cur = cost[i0][j] - u[i0] - v[j]
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0 }
        if (minv[j] < delta) { delta = minv[j]; j1 = j }
      }
      if (j1 < 0) break
      for (let j = 0; j <= m; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta } else minv[j] -= delta
      }
      j0 = j1
    } while (p[j0] !== -1)
    if (j0 === m) continue
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1 } while (j0 !== m)
  }
  const out = new Int32Array(n).fill(-1)
  for (let j = 0; j < m; j++) if (p[j] >= 0 && p[j] < n) out[p[j]] = j
  return out
}

// -- anchor: worlds the survey can place exactly ------------------------------

// The survey carries a sub-cell coordinate for 650 of these worlds, and those
// coordinates land a median 0.07 of a cell from a marker the plate actually
// drew — two independent sources agreeing to about a pixel. So for those worlds
// the question "which marker is this?" is already answered by geometry, and
// guessing from label width would only be a chance to get it wrong.
//
// Anchoring them first is also what makes the REST of the cell tractable: every
// marker claimed here leaves one fewer candidate for the names that have
// nothing but a label to go on. In the densest cells that is the difference
// between choosing among eleven markers and choosing among three.
//
// Within a cell the anchors are settled globally rather than nearest-first,
// because 183 of them want a marker some other anchor wants more.
const anchored = new Map()   // marker index -> name index, per cell
const anchorOf = new Map()   // "cell|nameIdx" -> marker

for (const [cell, names] of want) {
  const ms = (byCell.get(cell) ?? []).filter((m) => !isBadge(m))
  if (!ms.length) continue

  const wants = []
  names.forEach((e, i) => {
    const s = surveyByName.get(key(e.name))
    if (!s || s.Coord !== cell || s.SubGridX == null) return
    const gx = cell.charCodeAt(0) - 65 + tf.colShift + s.SubGridX
    const gy = +cell.split('-')[1] + s.SubGridY
    const at = tf.gridToPixel(gx, gy)
    wants.push({ i, px: at.px, py: at.py })
  })
  if (!wants.length) continue

  const C = wants.map((w) => ms.map((m) => Math.hypot(w.px - m.px, w.py - m.py)))
  const pick = hungarian(C)
  wants.forEach((w, k) => {
    const j = pick[k]
    if (j < 0) return
    // A survey coordinate that lands most of a cell away from any free marker
    // is not describing this dot; leave it to the label pass.
    if (C[k][j] > grid.colCell * 0.5) return
    anchored.set(ms[j].i, true)
    anchorOf.set(`${cell}|${w.i}`, { m: ms[j], d: C[k][j] })
  })
}
const anchorCount = anchorOf.size
console.log(`anchored ${anchorCount} worlds onto their marker from survey coordinates`)

for (const [cell, names] of want) {
  const ms = (byCell.get(cell) ?? []).slice()
  const labels = labelsOf(ms).filter((l) => !l.near.every((m) => anchored.has(m.i)))

  // Worlds whose caption has actually been read win outright: that is the map
  // telling us which dot it is, not an inference from how wide the caption is.
  const takenName = new Set()
  const usedByTruth = new Set()
  const normName = (x) => x.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  for (const m of ms) {
    const got = truth.get(`${cell}|${m.i}`)
    if (!got) continue
    const i = names.findIndex((e, k) => !takenName.has(k) && normName(e.name) === normName(got))
    if (i < 0) continue
    takenName.add(i)
    usedByTruth.add(m.i)
    placements.push({
      name: names[i].name, cell, px: m.px, py: m.py, r: m.r,
      notable: m.notable, rgb: m.rgb, marker: m.i,
      fit: null, distance: null, via: 'read off the plate',
    })
  }

  for (let i = 0; i < names.length; i++) {
    const a = anchorOf.get(`${cell}|${i}`)
    if (!a || takenName.has(i) || usedByTruth.has(a.m.i)) continue
    takenName.add(i)
    placements.push({
      name: names[i].name, cell, px: a.m.px, py: a.m.py, r: a.m.r,
      notable: a.m.notable, rgb: a.m.rgb, marker: a.m.i,
      fit: null, distance: +a.d.toFixed(1), via: 'survey anchor',
    })
  }

  // Computed here, after the truth pass, because a marker that has been read is
  // no longer a candidate for anything else.
  const worlds = ms.filter((m) => !isBadge(m) && !anchored.has(m.i) && !usedByTruth.has(m.i))

  if (!worlds.length) {
    for (let i = 0; i < names.length; i++) {
      if (!takenName.has(i)) unplaced.push({ ...names[i], why: 'no unclaimed world marker left in this cell' })
    }
    continue
  }

  // Candidates a single label could be: one name, or two joined the way the
  // plate joins them. Pairs are only worth offering when there is a marker
  // spare to carry the second world.
  const cands = []
  names.forEach((e, i) => cands.push({ names: [i], text: e.name, w: null, of: (st) => predict(e.name, st) }))
  if (worlds.length > labels.length) {
    for (let i = 0; i < names.length; i++) {
      for (let j = 0; j < names.length; j++) {
        if (i === j) continue
        const text = `${names[i].name} & ${names[j].name}`
        cands.push({ names: [i, j], text, w: null, of: (st) => predict(text, st) })
      }
    }
  }

  // Greedy: take the clearest label/candidate fit, consume it, repeat. Widths
  // here are far apart relative to the metric error, so the greedy order and the
  // optimal one agree; and greedy handles "this label is two names" naturally,
  // which a plain assignment cannot express.
  const takenLabel = new Set()
  const chosen = []
  for (;;) {
    let best = null
    labels.forEach((lab, li) => {
      if (takenLabel.has(li)) return
      for (const c of cands) {
        if (c.names.some((n) => takenName.has(n))) continue
        const cost = Math.abs(lab.width - c.of(lab.style))
        if (!best || cost < best.cost) best = { cost, li, c }
      }
    })
    if (!best) break
    takenLabel.add(best.li)
    best.c.names.forEach((n) => takenName.add(n))
    chosen.push(best)
  }

  // Hand each label's name(s) to the marker the plate set it against.
  //
  // Claims are settled in match order — clearest label first — and each takes
  // the nearest marker still free. Settling globally by distance instead was
  // tried and is worse: it lets a name be separated from the label that
  // identified it, which strands the labels matched later.
  const usedMarker = new Set()
  const claim = (nameIdx, label, why) => {
    const free = worlds.filter((m) => !usedMarker.has(m.i))
    if (!free.length) return false
    // Prefer the marker the pairing step already attached this label to. That
    // ran nearest-first over the whole plate and knows about markers in
    // neighbouring cells; re-deciding it here from the label box alone gets the
    // crowded cells wrong, because several markers are equidistant and the
    // label may sit left, right, above or below the one it belongs to.
    const owner = label.near.find((m) => !usedMarker.has(m.i) && !isBadge(m))
    const m = owner ?? free.reduce((a, b) => (gap(label.box, a) <= gap(label.box, b) ? a : b))
    usedMarker.add(m.i)
    const e = names[nameIdx]
    placements.push({
      name: e.name, cell, px: m.px, py: m.py, r: m.r, notable: m.notable, rgb: m.rgb,
      marker: m.i, fit: +Math.abs(label.width - predict(e.name, label.style)).toFixed(1),
      distance: +gap(label.box, m).toFixed(1), via: why,
    })
    return true
  }

  for (const ch of chosen) {
    const lab = labels[ch.li]
    // For a shared label the names read left to right, so the markers do too.
    ch.c.names.forEach((n, k) => claim(
      n, lab, ch.c.names.length === 2 ? `shared label (${k === 0 ? 'first' : 'second'})` : 'own label',
    ))
  }

  // Anything the plate left unlabelled: give the remaining names the remaining
  // markers, so they are still placed inside the right cell.
  names.forEach((e, i) => {
    if (takenName.has(i)) return
    const free = worlds.filter((m) => !usedMarker.has(m.i))
    if (!free.length) { unplaced.push({ ...e, why: 'more index names than world markers in this cell' }); return }
    const m = free[0]
    usedMarker.add(m.i)
    placements.push({
      name: e.name, cell, px: m.px, py: m.py, r: m.r, notable: m.notable, rgb: m.rgb,
      marker: m.i, fit: null, distance: null, via: 'no label matched — placed on a spare marker in the cell',
    })
  })

  for (const m of ms) if (!usedMarker.has(m.i) && !anchored.has(m.i) && !usedByTruth.has(m.i)) spare.push({ marker: m.i, cell, px: m.px, py: m.py, r: m.r, white: m.white, badge: isBadge(m) })
}

for (const e of gaz) if (!e.cell) unplaced.push({ ...e, why: 'no grid reference printed in the index' })

const byVia = {}
for (const p of placements) byVia[p.via] = (byVia[p.via] || 0) + 1
console.log(`\n${placements.length} of ${gaz.length} index worlds placed`)
for (const [v, n] of Object.entries(byVia).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${v}`)
console.log(`  ${unplaced.length} not placed`)
const badges = spare.filter((s) => s.badge).length
console.log(`  ${spare.length} markers spare (${badges} look like route badges, ${spare.length - badges} the detector invented)`)

if (report) {
  const own = placements.filter((p) => p.via === 'own label').map((p) => p.fit).sort((a, b) => a - b)
  console.log(`\nlabel width error where a label was matched: median ${own[own.length >> 1]}px, p90 ${own[Math.floor(own.length * 0.9)]}px`)
}

writeFileSync(join(T, 'placements.json'), JSON.stringify({
  scale: SCALE, placed: placements.length, placements, unplaced, spare,
}, null, 1))
console.log('\n→ trace/placements.json')
