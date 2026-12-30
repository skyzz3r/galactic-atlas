/**
 * Names on the map: of worlds, of the stops of a route, of the squares of the grid.
 *
 * Which names fit is worked out afresh from the camera of the moment, all layers in turn, before
 * anything is drawn. The only thing remembered from the frame before is how far each has faded.
 */
import { course } from '../course.ts'
import type { Layer } from '../model.ts'
import type { Planet } from '../../types.ts'
import { BODY, LEAN, TAU, TITLE, capOf, clamp, css, keep, lerp, loose, mix, reader, step, wide, type Frame, type Painter } from './kit.ts'
import { shade } from './text.ts'
import type { Atlas, Ctx, Sight } from './types.ts'

export const nameOf = (f: Frame, id: number) => f.project.worlds[id]?.name || f.atlas.world(id)?.name || ''
/** Widths of names in one face. There are enough of them, every frame, for a lookup of their own. */
const tables = keep<Map<string, number>>(8)
const widthsOf = (font: string, weight: string) => { const m = tables(`${weight}|${font}`, () => new Map()); return (t: string) => { let w = m.get(t); if (w === undefined) m.set(t, (w = wide(font, weight, t))); return w } }
/** Names of worlds have no place in hyperspace, nor among the starlines before it. */
export const outside = (s: Sight) => (1 - step(s.tunnel, 0, 0.35)) * (1 - step(s.streak, 0.04, 0.45))

/** Every world in the frame, by its number in the data; a radius below 0 means it is not. Once a frame, whatever number of layers name them. */
let eyed: Frame | undefined, X = new Float32Array(0), Y = X, D = X, R = X, K = X
function eye(f: Frame) {
  if (eyed === f) return
  eyed = f
  const { planets } = f.atlas, s = f.sight, n = planets.length, { W, H } = s
  if (X.length !== n) { X = new Float32Array(n); Y = new Float32Array(n); D = new Float32Array(n); R = new Float32Array(n); K = new Float32Array(n) }
  for (let i = 0; i < n; i++) {
    const p = planets[i], at = s.place(p.id), v = at && s.see(at.x, 0, at.z)
    R[i] = -1
    if (!v || v.x < -400 || v.x > W + 60 || v.y < -60 || v.y > H + 60 || f.project.worlds[p.id]?.hide) continue
    X[i] = v.x; Y[i] = v.y; D[i] = v.d; R[i] = s.radius(p.id)
  }
}
const places = new WeakMap<Planet[], Map<number, number>>()
const indexOf = (a: Atlas) => { let m = places.get(a.planets); if (!m) places.set(a.planets, (m = new Map(a.planets.map((p, i) => [p.id, i])))); return m }

/** How well known a world has to be to be named from this far off: as on the map, but without its steps, which a moving camera would show. */
const FLOOR = [[30, 0], [55, 0.14], [100, 0.26], [180, 0.46], [270, 0.6]]
function floorAt(d: number) {
  if (d <= FLOOR[0][0]) return 0
  for (let i = 1; i < FLOOR.length; i++) if (d < FLOOR[i][0]) { const [a, u] = FLOOR[i - 1], [b, w] = FLOOR[i]; return lerp(u, w, Math.log(d / a) / Math.log(b / a)) }
  return 0.6
}

/** The names a layer has a place for, each as twice the number of its world, and one more if it stands on the left. */
const tags = new WeakMap<Frame, Map<string, Set<number>>>()
const chosen = (l: Layer, f: Frame) => { let all = tags.get(f); if (!all) tags.set(f, (all = new Map())); const out = new Set<number>(); all.set(l.id, out); return out }
/** Big discs are pictures: no names of other worlds across them. */
export function discs(f: Frame) {
  eye(f)
  for (let i = 0; i < R.length; i++) if (R[i] > 18) f.taken.take(X[i] - R[i] * 0.8, Y[i] - R[i] * 0.8, X[i] + R[i] * 0.8, Y[i] + R[i] * 0.8)
}

export function choose(l: Layer, f: Frame) {
  const v = reader(l, f.t), out = chosen(l, f), s = f.sight, { planets } = f.atlas
  if (s.tunnel > 0.02 || s.streak > 0.12) return
  eye(f)
  const which = v<string>('which'), many = clamp(v<number>('many')), size = v<number>('size'), font = v<string>('font'), weight = v<string>('weight'), track = v<number>('track'), caps = v<boolean>('caps'), dist = s.pose.d
  const low = floorAt(dist) * (which === 'region' ? 0.55 : 1), floor = many < 0.5 ? lerp(0.96, low, many * 2) : low * (1 - (many - 0.5) * 2)
  let list: number[] = []
  if (which === 'route' || which === 'list') {
    const of = which === 'route' ? [...new Set(f.atlas.lanes.routes.find((r) => r.n === Number(v('route')))?.stops ?? [])] : (v<number[]>('ids') ?? []).flatMap((id) => indexOf(f.atlas).get(id) ?? [])
    list = of.filter((i) => planets[i]).sort((a, b) => planets[b].n - planets[a].n).slice(0, Math.ceil(of.length * Math.min(1, many * 2)))
  } else {
    const region = which === 'region' ? v<string>('region') : null
    for (let i = 0; i < planets.length; i++) if (R[i] >= 0 && planets[i].n >= floor && (!region || planets[i].region === region)) list.push(i)
  }
  for (const i of list) K[i] = planets[i].n - (D[i] / (dist + 1)) * 0.12
  // A world that fills the view needs no name. Equal ranks go by number: an order that changed from frame to frame would swap names for no reason.
  list = list.filter((i) => R[i] >= 0 && R[i] < s.H * 0.085 + size * 1.4 && !f.named.has(planets[i].id)).sort((a, b) => K[b] - K[a] || a - b)
  const of = widthsOf(font, weight), most = which === 'auto' || which === 'region' ? Math.round(20 + 200 * many) : 400, mid = size * 0.62
  for (const i of list) {
    if (out.size >= most) break
    const p = planets[i], x = X[i] + R[i] + size * 0.34
    if (x > s.W || x < 0 || Y[i] < size || Y[i] > s.H - size) continue
    const name = nameOf(f, p.id), t = caps ? name.toUpperCase() : name, w = of(t) * size * (p.big ? 1.09 : 1) + track * t.length, x0 = x - size * 0.3, x1 = x + w + size * 0.3
    // Whole or not at all: a name goes before the edge of the picture can cut it.
    if (x0 < 0 || x1 > s.W || Y[i] < size || Y[i] > s.H - size || !f.taken.free(x0, Y[i] - mid, x1, Y[i] + mid)) continue
    f.taken.take(x0, Y[i] - mid, x1, Y[i] + mid); f.named.add(p.id); out.add(i * 2)
  }
}

/** How far each name has faded, moved on by one frame. */
function levels(l: Layer, f: Frame): Map<number, number> | null {
  const want = tags.get(f)?.get(l.id), key = `names ${l.id}`, { dt, memory } = f.sight
  if (!want) return null
  eye(f)
  let up = memory.get(key) as Map<number, number> | undefined
  if (!up || dt === null) memory.set(key, (up = new Map([...want].map((i) => [i, 1]))))
  else {
    for (const i of want) up.set(i, Math.min(1, (up.get(i) ?? 0) + dt / 0.3))
    for (const [i, a] of up) if (!want.has(i)) { const b = a - dt / 0.22; if (b <= 0 || R[i >> 1] < 0) up.delete(i); else up.set(i, b) }
  }
  return up
}
type Script = { font: string; weight: string | number; size: number; track: number }
/** A name in the current colour and in a face already set, on a context made `loose`. */
function tag(ctx: Ctx, t: string, x: number, y: number, { font, weight, size, track }: Script, k: number) {
  y -= x * LEAN
  ctx.globalAlpha = 1; shade(ctx, t, font, weight, track, size, x, y, k)
  ctx.globalAlpha = k; ctx.fillText(t, x, y)
}

export const labels: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), size = v<number>('size'), font = v<string>('font'), weight = v<string>('weight'), track = v<number>('track'), caps = v<boolean>('caps'), { planets } = f.atlas, up = levels(l, f), all = clamp(v<number>('alpha')) * step(g.q, 0, 1)
  if (!up || all <= 0) return null
  loose(ctx)
  const color = v<string>('color'), famous = v<string>('big'), foot = capOf(font, weight) * size * 0.5
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${track}px`
  // By kind, so that the face and the colour are set three times and not once for every name.
  for (const kind of [0, 1, 2]) {
    const k = kind === 1 ? 1.09 : 1, script = { font, weight, size: size * k, track }
    ctx.font = (kind === 2 ? 'italic ' : '') + css(font, weight, size * k)
    ctx.fillStyle = kind === 1 ? famous : color
    for (const [key, a] of up) {
      const i = key >> 1, p = planets[i]
      if ((p.big ? 1 : p.kind && p.kind !== 'world' ? 2 : 0) !== kind) continue
      const name = nameOf(f, p.id)
      tag(ctx, caps ? name.toUpperCase() : name, X[i] + R[i] + size * 0.34, Y[i] + foot * k, script, all * a * a * (3 - 2 * a))
    }
  }
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  return null
}

// -- the stops of a route -----------------------------------------------------------------

type Stop = { i: number; at: number }
const lines = keep<Stop[]>(24)
/** The worlds a path calls at, and how far along it each lies, 0..1: on the very line the engine draws. */
function stopsOf(l: Layer, f: Frame): Stop[] {
  const v = reader(l, f.t), { planets, lanes } = f.atlas, of = v<string>('of'), ids = v<number[]>('ids') ?? [], n = Number(v('route'))
  return lines(of === 'route' ? `route ${n}` : `${of} ${ids.join()}`, () => {
    const r = lanes.routes.find((x) => x.n === n), pts = of === 'route' ? r?.pts ?? [] : course(lanes, planets, ids, of === 'straight'), stops = of === 'route' ? r?.stops ?? [] : ids.flatMap((id) => indexOf(f.atlas).get(id) ?? []), run = [0]
    for (let k = 2; k < pts.length; k += 2) run.push(run[run.length - 1] + Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]))
    const near = (i: number) => { let best = Infinity, at = 0; for (let k = 0; k < run.length; k++) { const d = (pts[k * 2] - planets[i].x) ** 2 + (pts[k * 2 + 1] - planets[i].z) ** 2; if (d < best) { best = d; at = run[k] } } return at / (run[run.length - 1] || 1) }
    return [...new Set(stops)].filter((i) => planets[i]).map((i) => ({ i, at: near(i) })).sort((p, q) => p.at - q.at)
  })
}
const STOP = 23, END = 29
/** Places are given out for the whole line at once, drawn or not, so that no name has to give way when the next one comes. */
export function chooseStops(l: Layer, f: Frame) {
  const s = f.sight, out = chosen(l, f)
  if (!reader(l, f.t)<boolean>('stops') || s.tunnel > 0.02 || s.streak > 0.12) return
  eye(f)
  const { planets } = f.atlas, list = stopsOf(l, f), end = (i: number) => i === list[0].i || i === list[list.length - 1].i
  for (const { i } of [...list].sort((a, b) => +end(b.i) - +end(a.i) || planets[b.i].n - planets[a.i].n || a.i - b.i)) {
    if (R[i] < 0 || R[i] > s.H * 0.16 || f.named.has(planets[i].id)) continue
    const size = end(i) ? END : STOP, w = wide(end(i) ? TITLE : BODY, end(i) ? 700 : 500, nameOf(f, planets[i].id)) * size, gap = R[i] + size * 0.55, mid = size * 0.6
    for (const side of [0, 1]) {
      const x = side ? X[i] - gap - w : X[i] + gap
      if (x < 6 || x + w > s.W - 6 || Y[i] < 10 || Y[i] > s.H - 10 || !f.taken.free(x - 5, Y[i] - mid, x + w + 5, Y[i] + mid)) continue
      f.taken.take(x - 5, Y[i] - mid, x + w + 5, Y[i] + mid); f.named.add(planets[i].id); out.add(i * 2 + side)
      break
    }
  }
  // Only now the rings round the stops: other names keep off them, but on a crowded line the stops' own may touch.
  for (const { i } of list) if (R[i] >= 0) f.taken.take(X[i] - R[i] - 6, Y[i] - R[i] - 6, X[i] + R[i] + 6, Y[i] + R[i] + 6)
}
export const path: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), up = v<boolean>('stops') ? levels(l, f) : null
  if (!up) return null
  const { planets } = f.atlas, list = stopsOf(l, f), draw = v<number>('draw'), tail = v<number>('tail'), color = v<string>('color'), all = clamp(v<number>('alpha')) * step(g.q, 0, 1) * outside(f.sight), first = list[0]?.i, last = list[list.length - 1]?.i
  const here = new Map(list.map((s) => [s.i, step((draw - s.at * 0.975) / 0.025, 0, 1) * (1 - step((tail - s.at * 0.975) / 0.025, 0, 1))]))
  ctx.strokeStyle = color; ctx.lineWidth = 1.8
  for (const [i, k] of here) {
    if (k * all <= 0.004 || R[i] < 0) continue
    // Each stop closes round its world as the line gets to it.
    ctx.globalAlpha = k * all * 0.9; ctx.beginPath(); ctx.arc(X[i], Y[i], (R[i] + 4.5) * (2 - k), 0, TAU); ctx.stroke()
  }
  loose(ctx)
  for (const big of [false, true]) {
    const face = big ? TITLE : BODY, weight = big ? 700 : 500, size = big ? END : STOP, script = { font: face, weight, size, track: 0 }, foot = capOf(face, weight) * size * 0.5
    ctx.font = css(face, weight, size); ctx.fillStyle = mix(color, '#ffffff', big ? 0.35 : 0.72)
    for (const [key, a] of up) {
      const i = key >> 1, k = here.get(i) ?? 0
      if ((i === first || i === last) !== big || k <= 0) continue
      const name = nameOf(f, planets[i].id), gap = R[i] + size * 0.55, slide = (1 - k) * size * 0.6
      tag(ctx, name, key & 1 ? X[i] - gap - wide(face, weight, name) * size + slide : X[i] + gap - slide, Y[i] + foot, script, all * k * a * a * (3 - 2 * a))
    }
  }
  return null
}

// -- the grid's letters --------------------------------------------------------------------

export const marks: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), m = f.atlas.meta, s = f.sight, U = m.unit, x0 = (m.colShift - m.cx) * U, z0 = (m.firstRow - m.cy) * U, { columns: C, rows: N } = m.plate.grid, size = v<number>('size'), font = v<string>('font'), weight = v<string>('weight'), track = v<number>('track'), foot = capOf(font, weight) * size * 0.5
  // The grid itself goes as the camera comes down to a world, and its letters with it.
  const all = clamp(v<number>('alpha')) * step(g.q, 0, 1) * outside(s) * step(s.pose.d, 5, 16)
  if (all <= 0.004) return null
  loose(ctx)
  ctx.font = css(font, weight, size); ctx.fillStyle = v<string>('color')
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${track}px`
  const row = (n: number, at: (i: number) => { x: number; y: number } | null, name: (i: number) => string) => {
    // Where squares are smaller than the letters, every other one goes, then every other of those.
    const p = at(n >> 1), q = at((n >> 1) + 1), room = p && q ? Math.hypot(p.x - q.x, p.y - q.y) / (size * 1.25) : 1
    for (let i = 0; i < n; i++) {
      const a = at(i), level = i % 4 === 0 ? 1 : i % 2 === 0 ? step(room, 0.4, 0.5) : step(room, 0.8, 1)
      if (!a || level <= 0 || a.x < 0 || a.x > s.W || a.y < 0 || a.y > s.H) continue
      const t = name(i), w = wide(font, weight, t) * size + track * (t.length - 1), edge = Math.min(a.x, s.W - a.x, a.y, s.H - a.y)
      tag(ctx, t, a.x - w / 2, a.y + foot, { font, weight, size, track }, all * level * step(edge, size * 0.3, size * 1.6))
    }
  }
  for (const z of [z0 - 3.2, z0 + N * U + 3.2]) row(C, (i) => s.see(x0 + (i + 0.5) * U, 0, z), (i) => String.fromCharCode(65 + i))
  for (const x of [x0 - 3.6, x0 + C * U + 3.6]) row(N, (i) => s.see(x, 0, z0 + (i + 0.5) * U), (i) => String(i + m.firstRow))
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  return null
}
