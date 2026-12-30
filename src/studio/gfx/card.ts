/** What is on record about a world: as a databank tile, a readout screen, a lower third or plain words. */
import { FACTS, type Layer, type Spot } from '../model.ts'
import type { Planet } from '../../types.ts'
import { colorOf, shortName } from '../../regions.ts'
import { AURE, BODY, HERE, ICE, RED, TAU, TITLE, aurebesh, capOf, carry, clamp, css, glide, keep, kept, lerp, mix, part, place, plot, poly, reader, rnd, see, seedOf, spill, step, tube, wide, type Frame, type Go, type Line, type Painter, type Pt } from './kit.ts'
import { nameOf } from './names.ts'
import { defocus } from './shapes.ts'
import { block, widthOf, wrap, write, type Block, type Face, type Ink } from './text.ts'
import { cutShape, figure } from './titles.ts'
import type { Ctx } from './types.ts'

// -- what there is to say -----------------------------------------------------------------

const KIND: Record<string, string> = { nebula: 'Nebula', cluster: 'Star cluster', belt: 'Asteroid field', station: 'Space station', ringworld: 'Ringworld' }
const BIOME: Record<string, string> = { city: 'City world', gas: 'Gas giant', volcanic: 'Volcanic world', ice: 'Ice world', ocean: 'Ocean world', desert: 'Desert world', barren: 'Barren world', jungle: 'Jungle world', forest: 'Forest world', swamp: 'Swamp world', temperate: 'Temperate world', savanna: 'Grassland world', mountain: 'Mountain world', badlands: 'Badlands world', tundra: 'Tundra world', toxic: 'Toxic world', crystal: 'Crystalline world' }
/** As `typeOf` in ui/Wings.tsx, which would bring React along. */
const typeOf = (p: Planet) => KIND[p.kind ?? ''] ?? BIOME[p.look?.biome ?? ''] ?? 'World'
const region = (p: Planet) => `${/^(Core|Colonies|Inner|Expansion|Mid|Outer|Deep|Unknown|Corporate)/.test(p.region) ? 'the ' : ''}${shortName(p.region)}`

type Fact = keyof typeof FACTS
/** The headings of the inspector, as short as a column wants them. */
const HEAD: Partial<Record<Fact, string>> = { type: 'Kind', distance: 'From the Core' }
const many = (n: number, one: string) => `${figure(n)} ${one}${n === 1 ? '' : 's'}`
const dp = (v: number) => (Number.isInteger(v) ? 0 : v < 10 ? 2 : 1)
const routesOf = (p: Planet, f: Frame) => { const i = f.atlas.planets.indexOf(p); return f.atlas.lanes.routes.filter((r) => r.stops.includes(i)).map((r) => r.name).join(', ') }
/** A fact beside its heading; and on its own, where it has to say what it is. Nothing where nothing is recorded. */
function say(p: Planet, k: Fact, f: Frame, alone: boolean): string | null {
  const n = (v: number | null | undefined, a: string, b: string) => (v == null ? null : alone ? b.replace('#', figure(v, dp(v))) : a.replace('#', figure(v, dp(v))))
  switch (k) {
    case 'type': return typeOf(p)
    case 'region': return shortName(p.region)
    case 'sector': return p.sector && alone && !/sector|space|worlds|provinces|region|system|cluster/i.test(p.sector) ? `${p.sector} sector` : p.sector
    case 'grid': return alone ? `Grid ${p.grid}` : p.grid
    case 'distance': return n(p.distance, '# light years', '# light years from the Core')
    case 'suns': return p.suns ? (alone ? many(p.suns, 'sun') : figure(p.suns)) : null
    case 'moons': return p.moons ? (alone ? many(p.moons, 'moon') : figure(p.moons)) : null
    case 'population': return p.population ? (alone ? `Population ${p.population}` : p.population) : null
    case 'diameter': return n(p.diameter, '# km', '# km across')
    case 'day': return n(p.day, '# hours', '#-hour day')
    case 'year': return n(p.year, '# days', '#-day year')
    case 'gravity': return n(p.gravity, '# standard', 'Gravity # standard')
    case 'routes': return routesOf(p, f) || null
    default: return p[k] ?? null
  }
}
/** Long lists are cut at a comma. */
const brief = (s: string, n: number) => { if (s.length <= n) return s; const i = s.lastIndexOf(',', n - 1), j = s.lastIndexOf(' ', n - 1); return `${s.slice(0, i > n * 0.35 ? i : j > 0 ? j : n)}\u2026` }

// -- the frames, as in ui/frame.tsx, at any size ----------------------------------------------

type Cut = { line: Line; heavy: Line[]; rows: Path2D }
const cuts = keep<Cut>(60)
/** Fine rows of light, as on a tube. */
const rowsOf = (w: number, h: number, u: number) => { const p = new Path2D(); for (let y = u * 1.5; y < h; y += u * 2.4) { p.moveTo(0, y); p.lineTo(w, y) } return p }
const cutOf = (look: string, w: number, h: number, u: number, tab: number) => cuts(`${look}|${w.toFixed(1)}|${h.toFixed(1)}|${u.toFixed(2)}|${tab.toFixed(1)}`, () => {
  const rows = rowsOf(w, h, u)
  if (look === 'tile') {
    const t = 28 * u, y0 = t + (h - t) * 0.3, y1 = t + (h - t) * 0.72
    return { rows, line: poly([[0, 0], [tab, 0], [tab + t, t], [w - 16 * u, t], [w, t + 16 * u], [w, h, 46 * u], [16 * u, h], [0, h - 16 * u], [0, y1], [7 * u, y1 - 7 * u], [7 * u, y0], [0, y0 - 7 * u]], 3 * u), heavy: [poly([[2.5 * u, y1 - 14 * u], [2.5 * u, y0 + 6 * u]], 0, false)] }
  }
  if (look === 'lower') { const c = 13 * u; return { rows, line: poly(cutShape(w, h, c).map(([x, y]) => [w - x, y] as Pt), 2 * u), heavy: [poly([[0, h * 0.3], [0, 0], [30 * u, 0]], 0, false)] } }
  const c = 13 * u, f = 15 * u, s = 7 * u
  return {
    rows,
    line: poly([[c, 0], [w * 0.36, 0], [w * 0.36 + s, s], [w * 0.66, s], [w * 0.66 + s, 0], [w - c, 0], [w, c], [w, h * 0.4], [w - s, h * 0.4 + s], [w - s, h * 0.7], [w, h * 0.7 + s], [w, h - f - c], [w - c, h - f], [w * 0.76, h - f], [w * 0.76 - f, h], [w * 0.3, h], [w * 0.3 - f, h - f], [c, h - f], [0, h - f - c], [0, h * 0.56], [6 * u, h * 0.56 - 6 * u], [6 * u, h * 0.3], [0, h * 0.3 - 6 * u], [0, c]], 3 * u),
    heavy: [poly([[0, Math.min(84 * u, h * 0.24)], [0, c], [c, 0], [w * 0.26, 0]], 0, false), poly([[w, h * 0.82], [w, h - f - c], [w - c, h - f], [w * 0.83, h - f]], 0, false)],
  }
})

/** The glass, its light and its outline. With `draw`, the outline is plotted and the screen strikes: a line of light, then the picture. */
function frame(ctx: Ctx, f: Frame, look: string, w: number, h: number, u: number, tab: number, accent: string, back: string, backAlpha: number, fit: number, g: Go) {
  // At rest it is a picture. One whose looks are being changed over time never rests.
  if (fit > 0 && (g.k !== 'draw' || g.q >= 1)) { kept(ctx, f, `card ${look} ${u} ${tab.toFixed(1)} ${accent} ${back} ${backAlpha}`, w, h, 28 * u, fit, (x) => frame(x, f, look, w, h, u, tab, accent, back, backAlpha, 0, HERE)); return }
  const o = cutOf(look, w, h, u, tab), was = ctx.globalAlpha, plots = g.k === 'draw' && g.q < 1, pen = plots ? step(part(g, 0, 0.62).q, 0, 1) : 1, glass = plots ? part(g, 0.06, 0.46).q : 1, lamp = plots ? tube(part(g, 0.24, 0.72).q) : 1, light = plots ? step(g.q, 0.4, 0.75) : 1, lit = look === 'tile' || look === 'lower' ? '#ffb45c' : '#6fc4ff'
  if (glass > 0) {
    ctx.save()
    if (glass < 1) { const x = step(glass, 0, 0.42), y = Math.max(0.006, step(glass, 0.42, 1)); ctx.translate(w / 2, h / 2); ctx.scale(Math.max(0.001, x), y); ctx.translate(-w / 2, -h / 2) }
    ctx.globalAlpha = was * lerp(1, backAlpha, step(glass, 0.42, 1)); ctx.fillStyle = mix(accent, back, step(glass, 0.36, 0.9)); ctx.fill(o.line.path)
    if (light > 0) {
      ctx.clip(o.line.path)
      const haze = ctx.createLinearGradient(0, 0, w * 0.25, h)
      haze.addColorStop(0, see(accent, 0.13)); haze.addColorStop(0.45, see(accent, 0.035)); haze.addColorStop(1, see(accent, 0.07))
      ctx.globalAlpha = was * light; ctx.fillStyle = haze; ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = mix(accent, '#ffffff', 0.4); ctx.lineWidth = 0.8 * u; ctx.globalAlpha = was * light * 0.045; ctx.stroke(o.rows)
    }
    ctx.restore()
  }
  ctx.globalAlpha = was
  spill(ctx, o.line, lit, 1.4 * u, u, 0.9 * light, pen)
  ctx.lineJoin = 'round'; ctx.strokeStyle = accent; ctx.lineWidth = 1.4 * u; plot(ctx, o.line, pen)
  if (lamp > 0) for (const x of o.heavy) { ctx.globalAlpha = was * lamp; spill(ctx, x, lit, 4.4 * u, u, 1.15); ctx.strokeStyle = accent; ctx.lineWidth = 4.4 * u; ctx.stroke(x.path) }
  ctx.globalAlpha = was
}

// -- instruments -----------------------------------------------------------------------------------

const small = (n: number) => Math.max(0, Math.min(1, n))
/** A ring of ticks lit up to the reading, `d` across, its middle at x, y. `k` runs it up. */
function dial(ctx: Ctx, x: number, y: number, d: number, of: number, value: (k: number) => string, unit: string, color: string, k: number, t: number) {
  const r = d * 0.39, on = Math.max(0.02, small(of)) * k, was = ctx.globalAlpha, N = 48
  const ring = (from: number, to: number) => { ctx.beginPath(); for (let i = from; i < to; i++) { const a = (i / N) * TAU - TAU / 4, c = Math.cos(a), s = Math.sin(a); ctx.moveTo(x + c * (r - d * 0.045), y + s * (r - d * 0.045)); ctx.lineTo(x + c * (r + d * 0.045), y + s * (r + d * 0.045)) } ctx.stroke() }
  ctx.lineWidth = d * 0.022; ctx.strokeStyle = color; ctx.globalAlpha = was * 0.22; ring(Math.ceil(on * N), N)
  ctx.globalAlpha = was; ctx.strokeStyle = '#ffffff'; ring(0, Math.ceil(on * N))
  ctx.strokeStyle = RED; ctx.lineWidth = d * 0.028; ctx.setLineDash([d * 0.011, d * 0.0353]); ctx.lineDashOffset = -t * 0.031 * d; ctx.beginPath(); ctx.arc(x, y, d * 0.295, 0, TAU); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0
  const a = on * TAU - TAU / 4, m = r + d * 0.075
  ctx.save(); ctx.translate(x + Math.cos(a) * m, y + Math.sin(a) * m); ctx.rotate(a + TAU / 4); ctx.fillStyle = RED; ctx.beginPath(); ctx.moveTo(0, d * 0.01); ctx.lineTo(d * 0.038, -d * 0.052); ctx.lineTo(-d * 0.038, -d * 0.052); ctx.fill(); ctx.restore()
  const s = value(1), size = Math.min(d * 0.17, (d * 0.47) / wide(TITLE, 700, s)), now = value(k)
  ctx.font = css(TITLE, 700, size); ctx.fillStyle = '#ffffff'; ctx.fillText(now, x - (wide(TITLE, 700, now) * size) / 2, y + size * 0.2)
  const us = Math.min(d * 0.088, (d * 0.44) / wide(BODY, 500, unit))
  ctx.font = css(BODY, 500, us); ctx.fillStyle = color; ctx.fillText(unit, x - (wide(BODY, 500, unit) * us) / 2, y + size * 0.2 + us * 1.35)
}
/** Suns filled, moons on their orbits. */
function orrery(ctx: Ctx, x: number, y: number, d: number, suns: number, moons: number, color: string, k: number, t: number) {
  const s = Math.min(3, suns), m = Math.min(6, moons), was = ctx.globalAlpha
  ctx.fillStyle = '#ffd98a'
  for (let i = 0; i < s; i++) { ctx.globalAlpha = was * k; ctx.beginPath(); ctx.arc(x + (i - (s - 1) / 2) * d * 0.15, y, d * 0.01 * (11 - s) * k, 0, TAU); ctx.fill() }
  for (let i = 0; i < m; i++) {
    const r = d * 0.01 * (24 + (i * 20) / Math.max(1, m - 1)), a = rnd(i + m, 3) * TAU + (t * TAU) / (9 + i * 4)
    ctx.globalAlpha = was * 0.42; ctx.strokeStyle = color; ctx.lineWidth = d * 0.009; ctx.beginPath(); ctx.arc(x, y, r, a, a + TAU * k); ctx.stroke()
    ctx.globalAlpha = was * k; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, d * 0.026, 0, TAU); ctx.fill()
  }
  ctx.globalAlpha = was
}
/** The block cipher along Imperial headers, ending at `x`. The red ones blink. */
function blocks(ctx: Ctx, x: number, y: number, h: number, seed: number, n: number, color: string, t: number) {
  const u = h / 12, was = ctx.globalAlpha
  for (let i = n - 1; i >= 0; i--) {
    const kind = Math.floor(rnd(seed, i) * 3), w = (5 + Math.floor(rnd(seed, i + 40) * 3) * 3) * u, red = rnd(seed, i + 80) > 0.7, r = (a: number, b: number, c: number, e: number) => ctx.fillRect(x + a * u, y + b * u, c, e * u)
    x -= w
    ctx.fillStyle = color
    if (kind === 0) r(0, 0, w, 12); else if (kind === 1) { r(0, 0, w, 5); r(0, 7, w, 5) } else r(0, 0, w, 3)
    if (kind === 2 || red) { const lit = red && (t / 2.6 + rnd(seed, i + 120)) % 1 < 0.63; ctx.fillStyle = red ? RED : color; ctx.globalAlpha = was * (red && !lit ? 0.3 : 1); if (kind === 2) r(0, 5, w, 7); else r(1.5, 3, w - 3 * u, 6); ctx.globalAlpha = was }
    x -= 2.5 * u
  }
}
/** Triangles that count along the tray at a screen's foot. */
function triangles(ctx: Ctx, x: number, y: number, u: number, n: number, color: string, t: number) {
  const w = 11 * u, on = Math.floor(t / 0.6) % n
  x -= (n * w + 2 * u) / 2
  ctx.lineWidth = u; ctx.lineJoin = 'miter'
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? 1 : -1, a = ctx.globalAlpha
    ctx.beginPath(); ctx.moveTo(x + i * w, y - s * 4.5 * u); ctx.lineTo(x + i * w + 13 * u, y - s * 4.5 * u); ctx.lineTo(x + i * w + 6.5 * u, y + s * 4.5 * u); ctx.closePath()
    if (i === on) { ctx.fillStyle = RED; ctx.fill() } else { ctx.globalAlpha = a * 0.45; ctx.strokeStyle = color; ctx.stroke(); ctx.globalAlpha = a }
  }
}

// -- the card ------------------------------------------------------------------------------------------

/** One thing on a card: how high, how far from the one above, how much there is to read, and how to draw it with its top at `y`. */
type Row = { h: number; gap: number; n: number; draw: (ctx: Ctx, y: number, g: Go) => void }
/** A card laid out: its size, where its middle stands across the frame, and how to draw it from its top left corner. */
type Plan = { w: number; h: number; x: number; draw: (ctx: Ctx, g: Go) => void }

const plans = new WeakMap<Frame, Map<string, Plan | null>>()
/** Laid out once a frame, before anything is drawn: names keep clear of it. */
export function cardOf(l: Layer, f: Frame): Plan | null {
  let all = plans.get(f)
  if (!all) plans.set(f, (all = new Map()))
  let p = all.get(l.id)
  if (p === undefined) all.set(l.id, (p = lay(l, f)))
  return p
}
export const card: Painter = (ctx, l, f, g) => {
  const p = cardOf(l, f)
  if (!p) return null
  const at = place(ctx, l, f, p.x), { w, h } = p
  if (g.k === 'type' || g.k === 'decode') ctx.globalAlpha *= step(g.q, 0, 0.16)
  else if (g.k !== 'draw') carry(ctx, g, w, h)
  ctx.translate(-w / 2, -h / 2)
  if (g.k === 'blur' && g.q < 1) defocus(ctx, f, g, w, h, (x) => p.draw(x, HERE))
  else p.draw(ctx, g)
  return at.box(w, h)
}

function lay(l: Layer, f: Frame): Plan | null {
  const v = reader(l, f.t), at = v<Spot | null>('at'), p = at && 'id' in at ? f.atlas.world(at.id) : undefined, look = v<string>('look'), size = v<number>('size'), color = v<string>('color'), seed = seedOf(l.id), u = size / 14, bare = look === 'bare', lower = look === 'lower', screen = look === 'screen'
  const accent = l.p.accent === undefined && screen ? ICE : v<string>('accent'), quiet = mix(color, '#000000', 0.18), head = mix(accent, color, 0.25), t = f.t, shade = bare ? Math.min(1, v<number>('backAlpha') * 1.05) : 0
  const title = String(v('text') || (p && at && 'id' in at ? nameOf(f, at.id) : '')), keys = ((v<Fact[]>('facts') ?? []) as Fact[]).filter((k) => k in FACTS), prose = String(v('prose') ?? '').trim()
  // What the facts below will say already, the line under the name does not.
  const said = keys.includes('type') ? '' : p ? (keys.includes('region') || lower ? typeOf(p) : `${typeOf(p)} in ${region(p)}`) : '', sub = String(v('sub') || said), script = v<boolean>('script') && aurebesh()
  if (!title && !p && !prose) return null
  const pad = bare ? 0 : (screen ? 1.5 : 1.7) * size, ink = (c: string): Ink => ({ color: c, shadow: shade }), rows: Row[] = [], put = (b: Block, x: number, gap: number, c: string, more?: Row['draw']) => { const i = rows.length; rows.push({ h: b.h, gap, n: b.n, draw: (ctx, y, q) => { more?.(ctx, y, q); write(ctx, b, x, y + b.cap, 'left', ink(c), q, seed + i) } }) }
  let w = v<number>('width')
  const { W: FW } = f.sight, x0 = (v<number>('x') / 100) * FW
  const fit = ['width', 'size', 'accent', 'back', 'backAlpha'].some((k) => Array.isArray(l.p[k])) ? 0 : v<number>('scale')

  if (lower) return lowerThird()
  const iw = w - pad * 2

  // The name fills the column, whatever its length.
  const big = title.toUpperCase(), words = big.split(' '), em = (s: string) => wide(TITLE, 800, s), most = screen ? 2.2 : 3.3, ts = clamp(iw / Math.max(...words.map(em), em(big) / (words.length > 2 ? 2.3 : words.length > 1 ? 1.75 : 1)), size * 1.2, size * most), tf: Face = { font: TITLE, weight: 800, size: ts }
  const strip = screen ? 12 * u + 22 * u : 0
  if (big) put(block(wrap(big, tf, iw, true), tf, 0.98), pad, 0, color)
  if (bare && big) rows.push({ h: 3 * u, gap: size * 0.72, n: 1, draw: (ctx, y, q) => { const k = glide(q.out, q.q), a = ctx.globalAlpha; ctx.fillStyle = accent; ctx.globalAlpha = a * step(q.q, 0, 0.3); ctx.fillRect(0, y, iw * k, 1.2 * u); ctx.fillRect(0, y - 1 * u, size * 2.6 * k, 3.2 * u); ctx.globalAlpha = a } })
  if (script && big) { const s0: Face = { font: AURE, weight: 400, size: size * 0.72, track: size * 0.13 }, k = Math.min(1, iw / widthOf(s0, big)); put(block([big], { ...s0, size: s0.size * k, track: s0.track! * k }), pad, size * 0.72, mix(accent, '#000000', 0.22)) }
  if (sub) { const dot = p ? size * 0.92 : 0; put(block(sub, { font: BODY, weight: 500, size: size * 1.08 }, 1.3, iw - dot), pad + dot, size * 0.86, color, (ctx, y, q) => { if (!dot) return; const a = ctx.globalAlpha; ctx.globalAlpha = a * step(q.q, 0, 0.5); ctx.fillStyle = colorOf(p!.region); ctx.fillRect(pad, y + (capOf(BODY, 500) * size * 1.08 - size * 0.56) / 2, size * 0.56, size * 0.56); ctx.globalAlpha = a }) }
  if (prose) put(block(prose, { font: BODY, weight: 400, size }, 1.55, iw), pad, size * 1.0, quiet)

  let rest = keys
  if (screen && p) {
    // Numbers go on dials, as many as fit; the rest are read out below.
    type Gauge = { keys: Fact[]; label: string; draw: (ctx: Ctx, x: number, y: number, d: number, k: number) => void }
    const gauge = (k: Fact, n: number | null, max: number, unit: string, label: string): Gauge[] => (keys.includes(k) && n != null ? [{ keys: [k], label, draw: (ctx, x, y, d, q) => dial(ctx, x, y, d, n / max, (z) => figure(n * z, dp(n)), unit, accent, q, t) }] : [])
    const s = keys.includes('suns') ? p.suns ?? 0 : 0, m = keys.includes('moons') ? p.moons ?? 0 : 0
    const all: Gauge[] = [...gauge('distance', p.distance, 60000, 'light years', 'From the Core'), ...(s || m ? [{ keys: ['suns', 'moons'] as Fact[], label: [s ? many(s, 'sun') : '', m ? many(m, 'moon') : ''].filter(Boolean).join(', '), draw: (ctx: Ctx, x: number, y: number, d: number, q: number) => orrery(ctx, x, y, d, s, m, accent, q, t) }] : []), ...gauge('diameter', p.diameter, 25000, 'km', 'Diameter'), ...gauge('day', p.day, 48, 'hours', 'Day'), ...gauge('gravity', p.gravity, 2, 'standard', 'Gravity')].slice(0, Math.max(2, Math.min(3, Math.floor(iw / (size * 5)))))
    if (all.length) {
      const d = Math.min(size * 6.4, (iw - size * 0.6 * (all.length - 1)) / all.length), lf: Face = { font: BODY, weight: 500, size: size * 0.86 }, cell = iw / all.length
      rest = keys.filter((k) => !all.some((x) => x.keys.includes(k)))
      rows.push({ h: d + size * 1.15, gap: size * 0.75, n: 16, draw: (ctx, y, q) => all.forEach((x, i) => { const z = part(q, i * 0.12, 0.76 + i * 0.12), cx = pad + cell * (i + 0.5), a = ctx.globalAlpha, b = block(x.label, lf); if (z.q <= 0) return; ctx.globalAlpha = a * step(z.q, 0, 0.35); x.draw(ctx, cx, y + d / 2, d, step(z.q, 0.05, 1)); write(ctx, b, cx, y + d + size * 0.3 + b.cap, 'center', { color: accent }); ctx.globalAlpha = a }) })
    }
  }
  const lines = p ? rest.flatMap((k) => { const s = say(p, k, f, false); return s ? [[HEAD[k] ?? FACTS[k], s]] : [] }) : [], ff: Face = { font: BODY, weight: 400, size: size * 0.97 }, hf: Face = { font: BODY, weight: 500, size: size * 0.97 }
  if (lines.length) {
    const col = Math.max(...lines.map(([a]) => widthOf(hf, a))) + size * 0.95, room = iw - col
    lines.forEach(([a, s], i) => { const b = block(brief(s, Math.max(24, Math.floor((room / size) * 5.4))), ff, 1.34, room), hb = block(a, hf); rows.push({ h: b.h, gap: i ? size * 0.76 : size * (rows.length ? 1.15 : 0), n: b.n, draw: (ctx, y, q) => { const one = q.k === 'type' && q.q < 1; write(ctx, hb, pad, y + hb.cap, 'left', { color: head, shadow: shade }, one ? part(q, 0, 0.4) : q, seed + i); write(ctx, b, pad + col, y + b.cap, 'left', ink(color), one ? part(q, 0.4, 1) : q, seed + 20 + i) } }) })
  }

  const top = bare ? 0 : screen ? 14 * u + strip : 28 * u + size * 1.5, foot = bare ? 0 : screen ? 15 * u + size * 1.5 : size * 1.75, h = rows.reduce((n, r, i) => n + r.h + (i ? r.gap : 0), top + foot)
  const draw = (ctx: Ctx, q: Go) => {
    if (!bare) {
      const grid = p ? p.grid : '', gf: Face = { font: TITLE, weight: 700, size: size * 1.08 }, tab = Math.max(74 * u, widthOf(gf, grid) + size * 2.1), gb = block(grid, gf), after = inside(q, 0, 0.1)
      frame(ctx, f, look, w, h, u, tab, accent, v('back'), v('backAlpha'), fit, q)
      if (screen) {
        const a = ctx.globalAlpha, y = 15 * u, k = q.k === 'draw' ? step(q.q, 0.45, 0.75) : 1
        ctx.globalAlpha = a * k
        if (grid) write(ctx, gb, pad, y + 11 * u, 'left', { color: accent }, after, seed)
        const sb = block('SURVEY RECORD', { font: AURE, weight: 400, size: size * 0.62, track: size * 0.09 }), sx = pad + (grid ? gb.w + size * 0.8 : 0)
        if (script) write(ctx, sb, sx, y + 10 * u, 'left', { color: RED }, after, seed + 1)
        blocks(ctx, w - pad, y, 12 * u, seed, clamp(Math.floor((w - pad - sx - (script ? sb.w + size : 0)) / (11 * u)), 0, 9), accent, t)
        ctx.globalAlpha = a * k * 0.22; ctx.fillStyle = accent; ctx.fillRect(pad, y + 21 * u, w - pad * 2, u)
        ctx.globalAlpha = a * k; triangles(ctx, w * 0.53, h - 7.5 * u, u * 0.9, 6, accent, t); ctx.globalAlpha = a
      } else if (grid) write(ctx, gb, size * 1.25, 14 * u + gb.cap / 2 + 1.5 * u, 'left', { color: accent }, after, seed)
    }
    const total = rows.reduce((n, r) => n + Math.min(60, r.n), 0)
    let y = top, before = 0
    rows.forEach((r, i) => { if (i) y += r.gap; const n = Math.min(60, r.n); r.draw(ctx, y, inside(q, before / total, 1 / Math.max(1, total / n), i === 0)); y += r.h; before += n })
  }
  /** The move of one thing on the card, `from` 0..1 of the way through it, as the whole comes in. */
  function inside(q: Go, from: number, share: number, first = false): Go {
    if (q.q >= 1) return q.k === 'type' ? { ...q, q: 1, since: 99 } : HERE
    if (q.k === 'type') return { ...part(q, 0.12 + from * 0.88, 0.12 + (from + Math.min(1 - from, share)) * 0.88), since: 99 }
    if (q.k === 'decode') return part(q, 0.08 + from * 0.42, 0.58 + from * 0.42)
    if (q.k === 'draw') return { ...part(q, 0.4 + from * 0.28, 0.72 + from * 0.28), k: first && !q.out ? 'decode' : 'rise' }
    if (q.k === 'rise' || q.k === 'drop' || q.k === 'left' || q.k === 'right') return part(q, 0.12 + from * 0.3, 0.7 + from * 0.3)
    return HERE
  }
  return { w, h, x: x0, draw }

  /** Wide and low, as broadcasts have them: the name on a plate, one line of facts on a strip under it. */
  function lowerThird(): Plan {
    const nf: Face = { font: TITLE, weight: 800, size: size * 2.7 }, sf: Face = { font: BODY, weight: 500, size: size * 1.04 }, sb: Face = { font: BODY, weight: 500, size: size * 1.12 }, room = f.sight.W * 0.94 / v<number>('scale'), inner = room - size * 3
    let name = block([title.toUpperCase()], nf), under = sub && !prose ? block(sub, sb) : prose ? block(prose, sb, 1.4, Math.max(w - size * 3, Math.min(inner, size * 34))) : null
    if (name.w > inner) name = block(name.lines, { ...nf, size: (nf.size * inner) / name.w })
    const tagged = p ? block(p.grid, { font: TITLE, weight: 700, size: size * 1.04 }) : null, tw = tagged ? tagged.w + size * 1.2 : 0
    const facts = p ? keys.filter((k) => k !== 'grid').flatMap((k) => say(p, k, f, true) ?? []).map((s) => block(brief(s, 34), sf)) : [], gap = size * 1.5
    let run = tw + size * 0.95, n = 0
    // As many facts as there is room for, whole ones; and a width that somebody has set is all the room there is.
    const most = l.p.width === undefined ? room : Math.min(room, Math.max(w, name.w + size * 2.6))
    for (const b of facts) { if (run + b.w + size > most) break; run += b.w + gap; n++ }
    const besides = under && !prose && name.w + size * 3.4 + under.w < Math.max(w, run), W = Math.max(w, name.w + size * 2.6 + (besides ? under!.w + size * 1.1 : 0), under && !besides ? under.w + size * 2.6 : 0, n ? run - gap + size * 1.3 : 0), H1 = name.h + size * 1.9 + (under && !besides ? under.h + size * 0.75 : 0), H2 = n || tagged ? size * 2.1 : 0, H = H1 + H2
    // Its length is its facts'. Where they would carry it out of the picture it moves over, unless it is being moved, or stands outside on purpose.
    const half = (W * v<number>('scale')) / 2 + FW * 0.02, x = Array.isArray(l.p.x) || x0 < 0 || x0 > FW || half * 2 > FW ? x0 : clamp(x0, half, FW - half)
    return { w: W, h: H, x, draw: (x, q) => {
      const soft = q.k !== 'draw' && q.k !== 'left' && q.k !== 'right' && q.k !== 'rise', a = part(q, 0, 0.6), b = part(q, 0.22, 0.8), open = (z: Go) => (soft || z.q >= 1 ? 1 : z.out ? 1 - (1 - z.q) ** 1.8 : 1 - (1 - z.q) ** 4), ka = open(a), kb = open(b), on = x.globalAlpha, word = (from: number, to: number): Go => (soft && q.k !== 'type' && q.k !== 'decode' ? HERE : { ...part(q, from, to), k: q.k === 'type' || q.k === 'decode' ? q.k : 'rise', since: 99 })
      if (H2 && kb > 0) {
        // The strip slides out from behind the plate.
        x.save(); x.beginPath(); x.rect(-20, H1, W + 40, H2 + 20); x.clip(); x.translate(0, (kb - 1) * H2)
        const sw = n ? run - gap + size * 1.3 : tw, c = size * 0.7
        x.globalAlpha = on * Math.min(1, v<number>('backAlpha') + 0.06); x.fillStyle = mix(v('back'), accent, 0.1); x.fill(poly([[0, H1], [sw, H1], [sw, H - c], [sw - c, H], [0, H]], 1.5 * u).path); x.globalAlpha = on
        if (tagged) { x.fillStyle = accent; x.fillRect(0, H1, tw, H2); write(x, tagged, tw / 2, H1 + H2 / 2 + tagged.cap / 2, 'center', { color: mix(v('back'), '#000000', 0.3) }) }
        let fx = tw + size * 0.95
        facts.slice(0, n).forEach((s, i) => { const z = word(0.4 + i * 0.07, 0.76 + i * 0.07); if (i) { x.globalAlpha = on * 0.55 * step(z.q, 0, 1); x.fillStyle = accent; x.fillRect(fx - gap / 2 - u * 0.6, H1 + H2 * 0.3, 1.2 * u, H2 * 0.4); x.globalAlpha = on } write(x, s, fx, H1 + H2 / 2 + s.cap / 2, 'left', { color: quiet }, z, seed + 5 + i); fx += s.w + gap })
        x.restore()
      }
      if (ka <= 0) return
      x.save(); if (ka < 1) { x.beginPath(); x.rect(-20, -20, (W + 40) * ka, H1 + 40); x.clip() }
      frame(x, f, 'lower', W, H1, u, 0, accent, v('back'), v('backAlpha'), fit, HERE); x.restore()
      const aure = script && block([title.toUpperCase()], { font: AURE, weight: 400, size: size * 0.58, track: size * 0.09 })
      if (aure && name.w + aure.w + size * 3.6 < W) write(x, aure, W - size * 1.3, size * 0.9 + aure.cap, 'right', { color: mix(accent, '#000000', 0.15) }, word(0.4, 0.95), seed + 2)
      write(x, name, size * 1.3, size * 0.95 + name.cap, 'left', { color }, word(0.2, 0.8), seed)
      if (under) { const y = besides ? size * 0.95 + name.cap : size * 0.95 + name.h + size * 0.75 + under.cap; write(x, under, besides ? W - size * 1.3 : size * 1.3, y, besides ? 'right' : 'left', { color: prose ? quiet : head }, word(0.34, 0.9), seed + 1) }
    } }
  }
}
