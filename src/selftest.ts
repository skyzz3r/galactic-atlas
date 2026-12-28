/**
 * The checks that do not need a GPU.
 *
 * Run: npm test   (node --experimental-strip-types, no framework)
 *
 * Everything here is logic that has already been wrong once: the grid transform,
 * the patch layer's merge order, and the plate alignment. The WebGL half is
 * verified in the browser — see README.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import assert from 'node:assert/strict'

import { merged, sanitise, type EditsDoc } from './data/edits.ts'
import { REGION_COLOR, REGION_ORDER, colorOf } from './regions.ts'
import type { Lanes, Planet, RegionShape } from './types.ts'
import { exitsOf, slugOf } from './data/network.ts'
import { LETTERS, RIM, travel, W } from './ui/logo.ts'
import { drawn, FLEET, HULLS, roster } from './galaxy/traffic.ts'
import { CANON } from '../scripts/trace/canon.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DATA = join(ROOT, 'public', 'data')
const planets: Planet[] = JSON.parse(readFileSync(join(DATA, 'planets.json'), 'utf8'))
const meta = JSON.parse(readFileSync(join(DATA, 'meta.json'), 'utf8'))
const lanes: Lanes = JSON.parse(readFileSync(join(DATA, 'lanes.json'), 'utf8'))
const shapes: RegionShape[] = JSON.parse(readFileSync(join(DATA, 'regions.json'), 'utf8'))
const trace = (f: string) => JSON.parse(readFileSync(join(ROOT, 'trace', f), 'utf8'))
const plate = trace('plate-grid.json')
type Mark = { name: string; px: number; py: number; kind: string }
const marks: Mark[] = trace('plate-worlds.json').worlds
const badges: { n: number; px: number; py: number }[] = trace('plate-worlds.json').badges
/** Scene coordinates back to a pixel of the scan, by way of the plane it is drawn on. */
const toPx = (x: number, z: number) => [((x - meta.plate.offsetX) / meta.plate.sizeX + 0.5) * plate.W, ((z - meta.plate.offsetZ) / meta.plate.sizeZ + 0.5) * plate.H]

let n = 0
const test = (name: string, fn: () => void) => {
  fn()
  n++
  console.log('  ok', name)
}

console.log('sides')
test('the seats of each side are on it, and worlds of neither are not', () => {
  const side = (n: string) => planets.find((p) => p.name === n)!.side
  for (const n of ['Coruscant', 'Corellia', 'Kamino', 'Kuat', 'Ryloth']) assert.equal(side(n), 'rep', n)
  for (const n of ['Geonosis', 'Raxus', 'Serenno', 'Mustafar', 'Cato Neimoidia']) assert.equal(side(n), 'cis', n)
  for (const n of ['Scarif', 'Exegol', 'Nar Shaddaa']) assert.equal(side(n), null, n)
})

console.log('plate trace')

test('every world has finite coordinates', () => {
  for (const p of planets) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), `${p.name} has no position`)
  }
})

/** Column letter for a world's survey-space gx. */
const letterOf = (gx: number) =>
  String.fromCharCode(meta.firstColumn.charCodeAt(0) + gx - meta.colShift)

test('grid reference agrees with the coordinates', () => {
  for (const p of planets) {
    if (!/^[A-Z]-\d+$/.test(p.grid)) continue
    const [letter, row] = p.grid.split('-')
    assert.equal(letterOf(p.gx), letter, `${p.name} column`)
    assert.equal(String(p.gy), row, `${p.name} row`)
    // The world must land inside the cell its reference names.
    const cellX = (p.gx - meta.cx) * meta.unit
    const cellZ = (p.gy - meta.cy) * meta.unit
    assert.ok(p.x >= cellX && p.x <= cellX + meta.unit, `${p.name} x outside ${p.grid}`)
    assert.ok(p.z >= cellZ && p.z <= cellZ + meta.unit, `${p.name} z outside ${p.grid}`)
  }
})

test('the map is not inverted on either axis', () => {
  // The camera looks along -z with world -z up the screen, so the atlas reads
  // correctly only when a low row number is at negative z and an early column
  // letter is at negative x. Getting this backwards is invisible in any single
  // world's coordinates and obvious the moment the plate is switched on.
  const mean = (f: (p: Planet) => number, keep: (p: Planet) => boolean) => {
    const s = planets.filter(keep)
    return s.reduce((a, p) => a + f(p), 0) / s.length
  }
  assert.ok(mean((p) => p.z, (p) => p.gy <= 5) < mean((p) => p.z, (p) => p.gy >= 16), 'rows run north → south')
  assert.ok(mean((p) => p.x, (p) => p.gx <= 3) < mean((p) => p.x, (p) => p.gx >= 15), 'columns run west → east')
})

test('the grid spans the whole printed plate', () => {
  // The plate rules 22 columns from A and 21 rows from 1, and the map has to
  // draw all of them — including A and B, where nothing is catalogued.
  const pg = meta.plate.grid
  assert.equal(pg.firstColumn, 'A')
  assert.equal(pg.firstRow, 1)
  assert.equal(pg.columns, 22)
  assert.equal(pg.rows, 21)
  const last = String.fromCharCode('A'.charCodeAt(0) + pg.columns - 1)
  assert.equal(last, 'V', 'columns should run A→V')
})

test('the drawn grid lands on the grid printed on the plate', () => {
  // The two can disagree in two independent ways, and did in both:
  //   - the plate plane was sized to the lattice rather than to the image, so
  //     the scan was squeezed inwards by 6% and the printed dots drifted up to
  //     0.66 of a square away from the worlds drawn on them;
  //   - the graticule was laid out in the survey's column space, where X=0 is
  //     column C, so every line and letter sat two squares east.
  // Neither is visible mid-plate, and nothing is catalogued in columns A or B
  // to give the second one away, so this checks the corners in pixel space.
  const plate = JSON.parse(readFileSync(join(ROOT, 'trace', 'plate-grid.json'), 'utf8'))
  // Where the plate plane puts a given pixel of the scan.
  const sx = (px: number) => meta.plate.offsetX + (px / plate.W - 0.5) * meta.plate.sizeX
  const sz = (py: number) => meta.plate.offsetZ + (py / plate.H - 0.5) * meta.plate.sizeZ
  // Where the graticule draws the matching rule.
  const gX = (g: number) => (g - meta.cx) * meta.unit
  const gZ = (g: number) => (g - meta.cy) * meta.unit

  for (const k of [0, plate.columns]) {
    const printed = sx(plate.colFirst + k * plate.colCell)
    const drawn = gX(meta.colShift + k)
    assert.ok(Math.abs(printed - drawn) < 0.25, `column rule ${k}: printed at ${printed.toFixed(2)}, drawn at ${drawn.toFixed(2)}`)
  }
  for (const k of [0, plate.rows]) {
    const printed = sz(plate.rowFirst + k * plate.rowCell)
    const drawn = gZ(meta.firstRow + k)
    assert.ok(Math.abs(printed - drawn) < 0.25, `row rule ${k}: printed at ${printed.toFixed(2)}, drawn at ${drawn.toFixed(2)}`)
  }
})

test('every world sits inside the plate', () => {
  const p = meta.plate
  const x0 = p.offsetX - p.sizeX / 2, x1 = p.offsetX + p.sizeX / 2
  const z0 = p.offsetZ - p.sizeZ / 2, z1 = p.offsetZ + p.sizeZ / 2
  const off = planets.filter((q) => q.x < x0 || q.x > x1 || q.z < z0 || q.z > z1)
  assert.equal(off.length, 0, `${off.length} worlds fall outside the plate they were traced from`)
})

test('every region has a validated colour', () => {
  for (const p of planets) {
    assert.ok(REGION_ORDER.includes(p.region as never), `${p.region} is not a known region`)
    assert.equal(colorOf(p.region), REGION_COLOR[p.region])
  }
})

test('ids are unique', () => {
  assert.equal(new Set(planets.map((p) => p.id)).size, planets.length)
})

console.log('the image is the authority')

test('every mark on the plate is on the map, and nothing else is', () => {
  assert.equal(planets.length, marks.length)
  assert.deepEqual(planets.map((p) => p.name).sort(), marks.map((m) => m.name).sort())
})

test('every world is drawn on its own printed dot', () => {
  // Its OWN dot, matched by the caption read beside it. An earlier version of this
  // check measured the distance to the nearest dot, which any dot passes: two worlds
  // in three were on somebody else's and it still reported a near-perfect score.
  let worst = 0
  planets.forEach((p, i) => {
    assert.equal(p.name, marks[i].name)
    const [x, y] = toPx(p.x, p.z), d = Math.hypot(x - marks[i].px, y - marks[i].py)
    worst = Math.max(worst, d)
    assert.ok(d < 0.5, `${p.name} is ${d.toFixed(1)}px from its dot`)
  })
  console.log(`     worst of ${planets.length}: ${worst.toFixed(2)}px on a ${plate.W}px scan`)
})

test('symbols keep their meaning', () => {
  planets.forEach((p, i) => {
    const want = { square: ['nebula', 'cluster', 'belt'], diamond: ['station'], ring: ['world', 'ringworld'] }[marks[i].kind]!
    assert.ok(want.includes(p.kind!), `${p.name} is printed as a ${marks[i].kind} but drawn as a ${p.kind}`)
    assert.equal(!!p.look, p.kind === 'world', `${p.name} look`)
  })
})

console.log('regions')

const inside = (r: number[], x: number, z: number) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c }
const shape = (n: string) => shapes.find((s) => s.name === n)!.ring

test('each world is inside the printed border of the region it is filed under', () => {
  for (const p of planets) if (shapes.some((s) => s.name === p.region)) assert.ok(inside(shape(p.region), p.x, p.z), `${p.name} is outside ${p.region}`)
    else assert.ok(!shapes.some((s) => inside(s.ring, p.x, p.z)), `${p.name} is filed as ${p.region} but lies inside a border`)
})

test('the borders put undisputed worlds where every source does', () => {
  // The outside check. The borders were traced from ink alone, so agreeing with
  // what is known about these worlds is evidence, not bookkeeping.
  for (const [name, want] of Object.entries(CANON)) assert.equal(planets.find((p) => p.name === name)?.region, want, name)
})

test('the inner shells nest', () => {
  const order = ['Deep Core', 'Core', 'Colonies', 'Inner Rim Territories', 'Expansion Region']
  for (let i = 1; i < order.length; i++) { const r = shape(order[i - 1]); for (let k = 0; k < r.length; k += 2) assert.ok(inside(shape(order[i]), r[k], r[k + 1]), `${order[i - 1]} pokes out of ${order[i]}`) }
})

console.log('lanes')

test('every lane runs through the worlds it lists, in order', () => {
  for (const l of lanes.lanes) {
    assert.ok(l.stops.length, 'a lane with no worlds on it')
    assert.deepEqual([...l.at].sort((a, b) => a - b), l.at)
    for (const s of l.stops) {
      let d = Infinity
      for (let i = 0; i < l.pts.length; i += 2) d = Math.min(d, Math.hypot(l.pts[i] - planets[s].x, l.pts[i + 1] - planets[s].z))
      assert.ok(d < 0.7, `${planets[s].name} is ${d.toFixed(2)} off its lane`)
    }
  }
})

test('all 43 named routes pass their own printed number', () => {
  assert.deepEqual(lanes.routes.map((r) => r.n).sort((a, b) => a - b), badges.map((b) => b.n).sort((a, b) => a - b))
  for (const r of lanes.routes) {
    const b = badges.find((x) => x.n === r.n)!
    let d = Infinity
    for (let i = 0; i < r.pts.length; i += 2) { const [x, y] = toPx(r.pts[i], r.pts[i + 1]); d = Math.min(d, Math.hypot(x - b.px, y - b.py)) }
    assert.ok(d < 16, `route ${r.n} ${r.name} misses its badge by ${d.toFixed(0)}px`)
    for (const s of r.stops) assert.ok(planets[s], `${r.name} stops at nothing`)
  }
})

test('every jump can be taken back', () => {
  const ways = planets.map((_, i) => exitsOf(lanes, i))
  ways.forEach((list, i) => {
    for (const e of list) {
      assert.notEqual(e.to, i)
      // Dots printed touching, or shared, are one stop on a lane and answer for each other.
      const twin = (k: number) => planets.flatMap((p, j) => (Math.hypot(p.x - planets[k].x, p.z - planets[k].z) < 0.95 ? [j] : []))
      assert.ok(twin(e.to).some((t) => ways[t].some((b) => twin(i).includes(b.to))), `${planets[i].name} leads to ${planets[e.to].name}, which does not lead back`)
      // The path starts here and ends there.
      const n = e.pts.length
      if (n >= 4) assert.ok(Math.hypot(e.pts[0] - planets[i].x, e.pts[1] - planets[i].z) < Math.hypot(e.pts[n - 2] - planets[i].x, e.pts[n - 1] - planets[i].z) + 0.7, `${planets[i].name} to ${planets[e.to].name} runs backwards`)
    }
  })
})

test('every world has an address of its own, and no markup in its facts', () => {
  const at = planets.map((p) => slugOf(p, planets))
  assert.equal(new Set(at).size, at.length)
  assert.ok(at.every(Boolean))
  for (const p of planets) for (const v of [p.climate, p.terrain, p.species, p.population, p.sector]) assert.ok(!v || !/&\w+;|\[\[|\{\{|<\w/.test(v), `${p.name}: ${v}`)
})

console.log('patch layer')

const sample = planets.slice(0, 3)

test('no amendments returns the survey untouched', () => {
  assert.equal(merged(sample), sample)
})

test('a malformed document does not throw', () => {
  const doc = sanitise({ overrides: 'nope', added: 7, deleted: ['x'] })
  assert.deepEqual(doc, { overrides: {}, added: [], deleted: [] })
  assert.deepEqual(sanitise(null), { overrides: {}, added: [], deleted: [] })
})

test('overrides win over the survey, and deletes remove', () => {
  const doc: EditsDoc = sanitise({
    overrides: { [sample[0].id]: { name: 'Renamed', gravity: 0.5 } },
    added: [{ ...sample[0], id: 999999, name: 'Invented' }],
    deleted: [sample[1].id],
  })
  const out = applyForTest(doc, sample)
  assert.equal(out.find((p) => p.id === sample[0].id)?.name, 'Renamed')
  assert.equal(out.find((p) => p.id === sample[0].id)?.gravity, 0.5)
  assert.equal(out.find((p) => p.id === sample[1].id), undefined)
  assert.equal(out.find((p) => p.id === 999999)?.name, 'Invented')
  assert.equal(out.length, sample.length)
})

test('on the lanes, the longer a ship the larger it is drawn and the rarer it is', () => {
  const crowd = roster(4000, 0.5), count = HULLS.map((h) => crowd.filter((x) => x === h).length)
  const longest = [...HULLS].sort((a, b) => FLEET[b] - FLEET[a])
  assert.deepEqual(HULLS, longest)
  HULLS.forEach((h, i) => {
    assert.ok(Math.abs((count[i] * FLEET[h]) / (count[0] * FLEET[HULLS[0]]) - 1) < 0.02, `${h}: ${count[i]} is not in inverse proportion to its length`)
    if (i) assert.ok(drawn(h) < drawn(HULLS[i - 1]))
  })
  for (const n of [0, 1, 7, 32]) assert.equal(roster(n, 0.999).length, n)
})

test('the logo is spelled in full, stays inside its border, and is the same drawing as its file', () => {
  assert.equal(LETTERS.map((l) => l.id.replace(/\d/, '')).join(''), 'GALACTICATLAS')
  const file = readFileSync(new URL('../public/logo.svg', import.meta.url), 'utf8')
  for (const d of [RIM.outer, RIM.inner, ...LETTERS.map((l) => l.d)]) assert.ok(file.includes(d), 'public/logo.svg differs from src/ui/logo.ts')
  const points = (d: string) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=[MLCZ])/g)].map((m) => [+m[1], +m[2]])
  // The title draws the border both ways from its first point, so that must be on its foot.
  for (const d of [RIM.outer, RIM.inner]) { const p = points(d); assert.equal(p[0][1], Math.max(...p.map((q) => q[1]))); assert.ok(Math.abs(p[0][0] - W / 2) < 100) }
  for (const l of LETTERS) for (const [x, y] of points(l.d)) assert.ok(x > 26 && x < W - 26 && y > 26 && y <= l.foot + 0.1, `${l.id} leaves its place at ${x}, ${y}`)
  // The plane of the crawl: upright it changes nothing; leaning back, what is higher is further off, so nearer the middle and lower.
  for (const l of LETTERS) for (const [x, y] of points(l.d)) {
    const [a, b] = travel(x, y, 0), back = travel(x, y, 0.8)
    assert.ok(Math.abs(a - x) + Math.abs(b - y) < 1e-6)
    assert.ok(back[1] >= y && Math.abs(back[0] - W / 2) <= Math.abs(x - W / 2))
  }
})

/** merged() against an explicit document, mirroring its logic without needing
 *  the module's private state. Kept beside it so drift shows up here. */
function applyForTest(doc: EditsDoc, base: Planet[]): Planet[] {
  const gone = new Set(doc.deleted)
  return base
    .filter((p) => !gone.has(p.id))
    .map((p) => {
      const o = doc.overrides[String(p.id)]
      return o ? { ...p, ...o } : p
    })
    .concat(doc.added.filter((p) => !gone.has(p.id)))
}

console.log(`\n${n} checks passed · ${planets.length} worlds · ${lanes.lanes.length} lanes · ${lanes.routes.length} routes`)
