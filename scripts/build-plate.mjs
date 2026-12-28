/**
 * Assemble public/data/* from what was read off the plate.
 *
 *   which worlds, their names, where    trace/plate-worlds.json   every printed symbol,
 *                                                                 captions read by eye
 *   which region a world is in          trace/borders.json        the printed border lines
 *   hyperlanes and their stops          trace/lanes.json          the printed ink
 *   the 43 named routes                 trace/routes-legend.json  waypoints, solved over
 *                                                                 the traced network
 *   physical facts, looks               raw-planets.json, trace/lore
 *
 * The image is the authority for everything it shows. The survey and the wiki only
 * add facts a map cannot carry; neither may move a world or rename it.
 *
 * Run: npm run build-data
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { makeTransform, ORIGIN } from './trace/grid.mjs'
import { lookOf } from './looks.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), T = join(ROOT, 'trace'), OUT = join(ROOT, 'public', 'data')
mkdirSync(OUT, { recursive: true })
const J = (f) => JSON.parse(readFileSync(join(T, f), 'utf8'))
const g = J('plate-grid.json'), tf = makeTransform(g, ORIGIN)
const { worlds, badges } = J('plate-worlds.json'), { borders, centre: core } = J('borders.json')
const traced = J('lanes.json'), legend = J('routes-legend.json')
const ENT = { ndash: '–', mdash: ', ', nbsp: ' ', amp: '&', quot: '"', minus: '-', times: '×', deg: '°' }
// Wiki text keeps its HTML entities; nobody should have to read one.
const lore = JSON.parse(readFileSync(join(T, 'lore', 'lore.json'), 'utf8').replace(/&(\w+);/g, (m, e) => (e === 'quot' ? '\\"' : ENT[e] ?? m)))
const survey = JSON.parse(readFileSync(join(ROOT, 'raw-planets.json'), 'utf8'))
const key = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const r3 = (v) => +v.toFixed(3)
const at = (px, py) => { const s = tf.pixelToScene(px, py); return [r3(s.x), r3(s.z)] }
const flat = (path) => path.flatMap(([x, y]) => at(x, y))
// The survey fills what nobody recorded with 0 (and a 24 h day, a 365 day year, 1 g).
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

// -- regions: a world is in the innermost printed border around it ------------
/** The survey has a handful of typing slips (Geonosis at 2,016 g). Out of any possible range means unknown. */
const within = (v, lo, hi) => (num(v) !== null && v >= lo && v <= hi ? v : null)
const LONG = { 'Inner Rim': 'Inner Rim Territories', 'Mid Rim': 'Mid Rim Territories', 'Outer Rim': 'Outer Rim Territories' }
const PRIORITY = ['Corporate Sector', 'Bothan Space', 'Hutt Space', 'Deep Core', 'Core', 'Colonies', 'Inner Rim', 'Expansion Region', 'Mid Rim', 'Outer Rim']
const inside = (poly, x, y) => {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}
// Beyond the Outer Rim line the plate prints "Unknown Regions" across the west; the rest is Wild Space.
const regionAt = (x, y) => {
  const r = PRIORITY.find((n) => inside(borders[n], x, y))
  return r ? LONG[r] ?? r : x < 1900 && y < 3700 ? 'Unknown Regions' : 'Wild Space'
}

// -- worlds -------------------------------------------------------------------
const bySurvey = new Map()
for (const p of survey) if (!bySurvey.has(key(p.Name))) bySurvey.set(key(p.Name), p)
// Ids outlive rebuilds: the editor's amendments are keyed by them.
const idFile = join(T, 'ids.json')
const ids = existsSync(idFile) ? J('ids.json') : Object.fromEntries(JSON.parse(readFileSync(join(OUT, 'planets.json'), 'utf8')).map((p) => [p.name, p.id]))
let next = Math.max(...Object.values(ids)) + 1
const kindOf = (w) => {
  if (w.kind === 'diamond') return 'station'
  if (/ringworld/i.test(w.name)) return 'ringworld'
  if (w.kind !== 'square') return 'world'
  return /belt|run$|drift|wreck/i.test(w.name) ? 'belt' : /cluster|steppes/i.test(w.name) ? 'cluster' : 'nebula'
}
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six']
const count = (s) => {
  if (!s) return null
  const m = /^\D{0,3}(\d+)/.exec(s)
  if (m) return +m[1]
  const w = WORDS.indexOf(s.split(/\W/)[0].toLowerCase())
  return w >= 0 ? w : null
}
/** Recorded on both sides in the Clone Wars, but Separatist seats or strongholds for the length of it. */
const SEATS = new Set(['Geonosis', 'Raxus', 'Serenno', 'Skako', 'Cato Neimoidia', 'Umbara', 'Lola Sayu', 'Saleucami', 'Desix'])
/** Whose side a world took, from the powers its article lists. Null where it lists neither. */
const sideOf = (name, held = '') => { const rep = /galactic republic/i.test(held), cis = /confederacy of independent systems/i.test(held); return cis && (!rep || SEATS.has(name)) ? 'cis' : rep ? 'rep' : null }
const seen = new Map()
const planets = worlds.map((w) => {
  const dup = seen.get(w.name) ?? 0
  seen.set(w.name, dup + 1)
  const uid = dup ? `${w.name} (${w.cell})` : w.name
  const l = lore[w.name] ?? {}, s = bySurvey.get(key(w.name)), [x, z] = at(w.px, w.py), gr = tf.toGrid(w.px, w.py), kind = kindOf(w)
  const region = regionAt(w.px, w.py)
  return {
    id: (ids[uid] ??= next++), name: w.name, x, z,
    grid: w.cell, gridAtlas: w.indexCell && w.indexCell !== w.cell ? w.indexCell : null, gx: Math.floor(gr.gx), gy: Math.floor(gr.gy),
    region, rawRegion: region, kind, big: !!w.big,
    sector: l.sector && !/^none$/i.test(l.sector) ? l.sector.split(/[,|]/)[0].trim().replace(/ sector$/i, '') : s?.Sector ?? null,
    sun: s?.SunName ?? null, suns: within(count(l.suns), 1, 6) ?? within(s?.Suns, 1, 6), moons: count(l.moons) ?? num(s?.Moons),
    position: num(s?.Position), diameter: within(s?.Diameter, 100, 300000), ...(num(s?.Diameter) ? { day: num(s.LengthDay), year: num(s.LengthYear), gravity: within(s.Gravity, 0.01, 10) } : { day: null, year: null, gravity: null }),
    // Measured on the map: the plate's own scale is 5,000 light years to a square.
    distance: Math.round((Math.hypot(w.px - core[0], w.py - core[1]) / g.colCell) * 50) * 100,
    image: s?.Image ?? null, climate: l.climate ?? null, terrain: l.terrain ?? null, species: l.species ?? null, population: l.population?.replace(/:\s*,\s*/g, ': ') ?? null, page: l.page ?? null, side: sideOf(w.name, l.affiliation),
    look: kind === 'world' ? lookOf(w.name, l) : null,
    note: '', n: 0, atlas: true, px: +w.px.toFixed(1), py: +w.py.toFixed(1),
  }
})
const idx = new Map()
planets.forEach((p, i) => { idx.set(key(p.name) + '@' + p.grid, i); if (!idx.has(key(p.name))) idx.set(key(p.name), i) })
const find = (n) => { const [a, b] = n.split('@'); return b ? idx.get(key(a) + '@' + b) : idx.get(key(a)) }

// -- hyperlanes ---------------------------------------------------------------
const lanes = traced.map((l) => ({ trunk: l.trunk, pts: flat(l.path), stops: l.stops.map(find), at: l.at }))

// Named routes: walk the traced network from waypoint to waypoint. Nodes are the
// worlds (index = planet index) followed by every place one lane runs into another.
const nodes = planets.map((p) => ({ x: p.px, y: p.py, e: [] }))
// Worlds that share one printed dot share one node.
const node = (i) => planets.findIndex((p) => p.px === planets[i].px && p.py === planets[i].py)
const nodeAt = (x, y) => {
  for (let i = 0; i < nodes.length; i++) if (Math.hypot(nodes[i].x - x, nodes[i].y - y) < 9) return i
  return nodes.push({ x, y, e: [] }) - 1
}
const nearest = (path, x, y) => {
  let b = Infinity, k = 0
  path.forEach((q, i) => { const d = Math.hypot(q[0] - x, q[1] - y); if (d < b) { b = d; k = i } })
  return [b, k]
}
const cuts = traced.map((l) => new Map(l.stops.map((s) => { const i = node(find(s)); return [nearest(l.path, planets[i].px, planets[i].py)[1], i] })))
const badgeNode = new Map(badges.map((b) => [b.n, nodes.push({ x: b.px, y: b.py, e: [] }) - 1]))
traced.forEach((l, li) => { for (const n of l.badges) { const b = badges.find((x) => x.n === n), k = nearest(l.path, b.px, b.py)[1]; if (!cuts[li].has(k)) cuts[li].set(k, badgeNode.get(n)) } })
traced.forEach((l, li) => {
  for (const e of [0, l.path.length - 1]) {
    if (cuts[li].has(e)) continue
    const [x, y] = l.path[e], n = nodeAt(x, y)
    cuts[li].set(e, n)
    traced.forEach((m, mi) => { if (mi === li) return; const [d, k] = nearest(m.path, x, y); if (d < 12 && !cuts[mi].has(k)) cuts[mi].set(k, n) })
  }
})
traced.forEach((l, li) => {
  const ks = [...cuts[li].keys()].sort((a, b) => a - b)
  for (let i = 1; i < ks.length; i++) {
    const seg = l.path.slice(ks[i - 1], ks[i] + 1), a = cuts[li].get(ks[i - 1]), b = cuts[li].get(ks[i])
    if (a === b) continue
    let d = 0
    for (let j = 1; j < seg.length; j++) d += Math.hypot(seg[j][0] - seg[j - 1][0], seg[j][1] - seg[j - 1][1])
    nodes[a].e.push({ to: b, d, seg, trunk: l.trunk })
    nodes[b].e.push({ to: a, d, seg: seg.slice().reverse(), trunk: l.trunk })
  }
})
/** Cheapest drawn way from a to b; `not` = a node it may not step to first (no doubling back). */
function walk(a, b, main, not = -1) {
  const D = new Map([[a, 0]]), P = new Map(), Q = new Set([a])
  while (Q.size) {
    let u = null
    for (const q of Q) if (u === null || D.get(q) < D.get(u)) u = q
    Q.delete(u)
    if (u === b) break
    for (const e of nodes[u].e) {
      if (u === a && e.to === not) continue
      const d = D.get(u) + e.d * (main && !e.trunk ? 6 : 1)
      if (d < (D.get(e.to) ?? Infinity)) { D.set(e.to, d); P.set(e.to, [u, e]); Q.add(e.to) }
    }
  }
  if (!P.has(b)) return null
  const o = []
  for (let v = b; v !== a;) { const [u, e] = P.get(v); o.unshift(e); v = u }
  return o
}
const len = (es) => (es ? es.reduce((s, e) => s + e.d, 0) : 1e9)
const routes = [], trouble = []
for (const r of legend.routes) {
  const ok = []
  for (const w of r.waypoints) {
    const n = w[0] === '@' ? nodeAt(...w.slice(1).split(',').map(Number)) : find(legend.aliases[w] ?? w)
    if (n === undefined) trouble.push(`#${r.n} ${r.name}: ${w} is not on the plate`)
    // The legend may list a world its lane is only drawn past.
    else if (!nodes[n >= planets.length ? n : node(n)].e.length) trouble.push(`#${r.n} ${r.name}: the lane is drawn past ${w}, not through it`)
    else ok.push(n >= planets.length ? n : node(n))
  }
  // The printed number badge sits on the route it names, so the route must pass it:
  // where the shortest way misses, go round by the leg that costs least.
  const bn = badgeNode.get(r.n), b = badges.find((x) => x.n === r.n)
  let legs = ok.slice(1).map((n, i) => walk(ok[i], n, !!r.main))
  if (nodes[bn].e.length && !legs.some((es) => es?.some((e) => e.to === bn))) {
    const opt = legs.map((es, i) => { const a = walk(ok[i], bn, !!r.main), c = a && walk(bn, ok[i + 1], !!r.main, a.length > 1 ? a.at(-2).to : ok[i]); return { i, cost: len(a) + len(c) - len(es), es: a && c ? [...a, ...c] : null } })
    const tail = walk(ok.at(-1), bn, !!r.main)
    if (tail) { const on = nodes[bn].e.find((e) => e.to !== tail.at(-1).from && !tail.some((t) => t.to === e.to) && e.to !== ok.at(-1)); opt.push({ i: legs.length, cost: len(tail) * 3, es: on ? [...tail, on] : tail }) }
    const best = opt.sort((a, c) => a.cost - c.cost)[0]
    if (best.es) legs[best.i] = best.es
  }
  const path = [], stops = ok[0] < planets.length ? [ok[0]] : []
  legs.forEach((es, i) => {
    if (!es) return trouble.push(`#${r.n} ${r.name}: no drawn lane ${planets[ok[i]]?.name} – ${planets[ok[i + 1]]?.name}`)
    for (const e of es) { path.push(...(path.length ? e.seg.slice(1) : e.seg)); if (e.to < planets.length && !stops.slice(-2).includes(e.to)) stops.push(e.to) }
  })
  const off = path.length ? nearest(path, b.px, b.py)[0] : null
  if (off === null || off > 16) trouble.push(`#${r.n} ${r.name}: badge ${off === null ? 'n/a' : off.toFixed(0) + 'px'} off its own line`)
  routes.push({ n: r.n, name: r.name, main: !!r.main, stops, pts: flat(path), badge: at(b.px, b.py), off: off === null ? null : r3(off) })
}

// -- which names the map should spend its labels on ---------------------------
const FAMOUS = new Set(['Coruscant', 'Tatooine', 'Hoth', 'Naboo', 'Endor', 'Dagobah', 'Mustafar', 'Kashyyyk', 'Corellia', 'Alderaan', 'Bespin', 'Geonosis', 'Kamino', 'Mandalore', 'Jakku', 'Scarif', 'Yavin', 'Kessel', 'Dathomir', 'Ryloth', 'Lothal', 'Csilla', 'Exegol', 'Jedha', 'Batuu', 'Moraband', 'Onderon', 'Nevarro', 'Utapau', 'Bothawui', 'Eriadu', 'Sullust', 'Kuat', 'Malastare', 'Felucia', 'Crait', 'Nal Hutta', 'Mon Calamari', 'Ahch-To'])
const onTrunk = new Set(lanes.filter((l) => l.trunk).flatMap((l) => l.stops)), onLane = new Map()
for (const l of lanes) for (const s of l.stops) onLane.set(s, (onLane.get(s) ?? 0) + 1)
planets.forEach((p, i) => {
  p.n = r3(Math.min(1, 0.08 + (p.big ? 0.42 : 0) + (onTrunk.has(i) ? 0.12 : 0) + Math.min(0.12, (onLane.get(i) ?? 0) * 0.04) + (lore[p.name]?.interest || p.species ? 0.06 : 0) + (FAMOUS.has(p.name) ? 0.3 : 0)))
})

// -- write --------------------------------------------------------------------
// Where the plate prints each region's name chip, measured on a 1900px copy.
const S = g.W / 1900
const CHIP = { 'Deep Core': [970, 908], Core: [835, 926], Colonies: [788, 979], 'Inner Rim': [771, 1097], 'Expansion Region': [855, 1246], 'Mid Rim': [759, 1273], 'Outer Rim': [848, 1617], 'Corporate Sector': [1567, 300], 'Hutt Space': [1590, 960], 'Bothan Space': [1493, 1130] }
const regions = Object.entries(borders).map(([n, poly]) => ({ name: LONG[n] ?? n, ring: flat(poly), label: at(CHIP[n][0] * S, CHIP[n][1] * S) }))
const tl = tf.pixelToScene(0, 0), br = tf.pixelToScene(g.W, g.H)
// The plane is sized to the IMAGE, whose edges lie outside its own printed rules.
const plate = {
  image: 'img/plate.webp', sizeX: r3(br.x - tl.x), sizeZ: r3(br.z - tl.z), offsetX: r3((tl.x + br.x) / 2), offsetZ: r3((tl.z + br.z) / 2),
  grid: { columns: g.columns, rows: g.rows, firstColumn: g.firstColumn, firstRow: g.firstRow },
}
writeFileSync(idFile, JSON.stringify(ids))
writeFileSync(join(OUT, 'planets.json'), JSON.stringify(planets))
writeFileSync(join(OUT, 'lanes.json'), JSON.stringify({ lanes, routes }))
writeFileSync(join(OUT, 'regions.json'), JSON.stringify(regions))
writeFileSync(join(OUT, 'meta.json'), JSON.stringify({
  unit: ORIGIN.unit, cx: ORIGIN.cx, cy: ORIGIN.cy, firstColumn: g.firstColumn, firstRow: g.firstRow, colShift: tf.colShift,
  centre: at(...core), plate, unknown: at(470 * S, 931 * S),
}))
mkdirSync(join(ROOT, 'public', 'img'), { recursive: true })
await sharp(join(ROOT, g.source)).resize({ width: 4096 }).webp({ quality: 86, effort: 6 }).toFile(join(ROOT, 'public', 'img', 'plate.webp'))

const tally = (f) => Object.entries(planets.reduce((o, p) => ((o[f(p)] = (o[f(p)] ?? 0) + 1), o), {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')
console.log(`${planets.length} worlds\n  regions: ${tally((p) => p.region)}\n  kinds: ${tally((p) => p.kind)}\n  biomes: ${tally((p) => p.look?.biome ?? '-')}\n  looks: ${tally((p) => p.look?.src ?? '-')}`)
console.log(`${lanes.length} lanes, ${routes.length} named routes`)
for (const t of trouble) console.log('  ' + t)
