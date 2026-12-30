/**
 * What the flat layers share: colours, small canvases, caches with an end to them, faces, the
 * console's stepped outlines, and how a thing as a whole arrives and leaves.
 */
import { ease, val, type Layer, type Move, type Project } from '../model.ts'
import type { Atlas, Box, Ctx, Sight } from './types.ts'

/** One frame being drawn. */
export type Frame = {
  project: Project; sight: Sight; atlas: Atlas; t: number
  /** Where names may not go; and the worlds that something else names already. */
  taken: Room; named: Set<number>
}
/** What is taken of the frame, by bands of its height, so that asking is quick however much there is. Boxes are left, top, right, bottom. */
export class Room {
  private bands: number[][]
  constructor(H: number) { this.bands = Array.from({ length: Math.ceil(H / 40) + 1 }, () => []) }
  private band(y: number) { return Math.max(0, Math.min(this.bands.length - 1, (y / 40) | 0)) }
  take(a: number, b: number, c: number, d: number) { for (let i = this.band(b); i <= this.band(d); i++) this.bands[i].push(a, b, c, d) }
  free(a: number, b: number, c: number, d: number) {
    for (let i = this.band(b); i <= this.band(d); i++) { const t = this.bands[i]; for (let j = 0; j < t.length; j += 4) if (a < t[j + 2] && c > t[j] && b < t[j + 3] && d > t[j + 1]) return false }
    return true
  }
}
export type Painter = (ctx: Ctx, l: Layer, f: Frame, g: Go) => Box | null
/** The values of a layer at the moment being drawn. */
export const reader = (l: Layer, t: number) => <T>(k: string) => val(l, k, t) as T

export const TAU = Math.PI * 2
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k
export const step = (v: number, a: number, b: number) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k) }

/** A number for a layer, and from it as many others as are needed: the same ones every time. */
export const seedOf = (id: string) => { let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619); return h >>> 0 }
export const rnd = (seed: number, i: number) => { let h = Math.imul(seed ^ Math.imul(i + 1, 0x9e3779b1), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }

// -- colours ----------------------------------------------------------------------------

export const ICE = '#cfe9f0', CREAM = '#f5ebcd', RED = '#ff3b30', DEEP_RED = '#a3161a', GOLD = '#d9c48a'
const rgb = (c: string) => { const s = c.replace('#', ''), n = parseInt(s.length === 3 ? [...s].map((x) => x + x).join('') : s.slice(0, 6), 16) || 0; return [n >> 16, (n >> 8) & 255, n & 255] }
const hex = (v: number[]) => '#' + v.map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('')
export const mix = (a: string, b: string, k: number) => { const p = rgb(a), q = rgb(b); return hex(p.map((v, i) => lerp(v, q[i], k))) }
export const see = (c: string, a: number) => `rgba(${rgb(c).join(',')},${a})`
/** Glows are drawn ahead in their colour. One whose colour changes must not need a new one every frame, so they go in steps nobody sees in a blur. */
export const coarse = (c: string) => hex(rgb(c).map((v) => Math.round(v / 17) * 17))

// -- caches and canvases -------------------------------------------------------------------

const shelves: Map<string, unknown>[] = []
/** Things worth keeping, the least recently used of which go when there are more than `max`. */
export function keep<T>(max: number) {
  const m = new Map<string, T>()
  shelves.push(m)
  return (key: string, make: () => T): T => {
    let v = m.get(key)
    if (v !== undefined) m.delete(key)
    else v = make()
    m.set(key, v)
    if (m.size > max) m.delete(m.keys().next().value as string)
    return v
  }
}
const faces: FontFaceSet | undefined = typeof document === 'undefined' ? (globalThis as unknown as { fonts?: FontFaceSet }).fonts : document.fonts
let script: boolean | undefined
// What was measured or drawn before a face came was set in another one.
faces?.addEventListener?.('loadingdone', () => { for (const m of shelves) m.clear(); script = undefined })
/** Is Aurebesh installed on this computer? It is only ever used from there. */
export const aurebesh = () => (script ??= !!faces?.check("10px 'Aurebesh Local'"))

export type Sheet = HTMLCanvasElement | OffscreenCanvas
export function sheet(w: number, h: number): [Sheet, Ctx] {
  const W = Math.max(1, Math.ceil(w)), H = Math.max(1, Math.ceil(h))
  const cv: Sheet = typeof document === 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H })
  const x = cv.getContext('2d') as Ctx
  exact(x)
  return [cv, x]
}
/** Letters placed to a fraction of a pixel, as wide at any size as at any other. */
export const exact = (x: Ctx) => { if ('textRendering' in x) x.textRendering = 'geometricPrecision'; x.textBaseline = 'alphabetic'; x.textAlign = 'left' }

/** Browsers stand small text on whole pixels, so that a name following a slow camera climbs in steps. Text that leans at all they place freely: this much nobody sees. */
export const LEAN = 5e-4
/** Let the text at a place move smoothly. */
export const loose = (ctx: Ctx, x = 0) => ctx.transform(1, LEAN, 0, 1, 0, -LEAN * x)

// -- faces ------------------------------------------------------------------------------------

export const FONTS: { name: string; label: string }[] = [
  { name: 'Serif Gothic', label: 'Serif Gothic' }, { name: 'Libre Franklin', label: 'Libre Franklin' }, { name: 'Sofia Sans Extra Condensed', label: 'Sofia Sans Extra Condensed' }, { name: 'Aurebesh Local', label: 'Aurebesh (if installed)' },
  { name: 'Arial', label: 'Arial' }, { name: 'Arial Black', label: 'Arial Black' }, { name: 'Impact', label: 'Impact' }, { name: 'Trebuchet MS', label: 'Trebuchet' }, { name: 'Georgia', label: 'Georgia' }, { name: 'Times New Roman', label: 'Times New Roman' }, { name: 'Courier New', label: 'Courier New' },
]
export const TITLE = 'Serif Gothic', BODY = 'Libre Franklin', AURE = 'Aurebesh Local'
const behind: Record<string, string> = { [TITLE]: "'Libre Franklin', sans-serif", [BODY]: "'Franklin Gothic Medium', 'Segoe UI', sans-serif", Georgia: 'serif', 'Times New Roman': 'serif', 'Courier New': 'monospace' }
export const css = (font: string, weight: string | number, size: number) => `${weight} ${Math.round(size * 100) / 100}px "${font}", ${behind[font] ?? 'sans-serif'}`

let pen: Ctx | undefined
const measure = (font: string, weight: string | number, s: string) => { pen ??= sheet(1, 1)[1]; pen.font = css(font, weight, 100); return pen.measureText(s) }
const widths = keep<number>(2000), runs = keep<Float64Array>(500), heights = keep<number>(80)
/** Width of a line, in ems and without letter spacing. */
export const wide = (font: string, weight: string | number, s: string) => widths(`${weight}|${font}|${s}`, () => measure(font, weight, s).width / 100)
/** Where each letter of a line starts, in ems: set singly there, they fall exactly where the whole line puts them, kerning included. */
export const along = (font: string, weight: string | number, s: string) => runs(`${weight}|${font}|${s}`, () => { let u = ''; return Float64Array.from([...s, ''], (c) => { const w = u ? measure(font, weight, u).width / 100 : 0; u += c; return w }) })
/** Height of a capital, in ems. Lines are centred by it, not by the box the font asks for. */
export const capOf = (font: string, weight: string | number) => heights(`${weight}|${font}`, () => measure(font, weight, 'H').actualBoundingBoxAscent / 100 || 0.7)

// -- the console's outlines ---------------------------------------------------------------------

export type Pt = [number, number, number?]
export type Line = { path: Path2D; len: number }
/** As `trace` in ui/frame.tsx: a polygon with softened corners, a point may carry its own radius. Its length comes with it, so that it can be plotted on. */
export function poly(p: Pt[], r = 3, closed = true): Line {
  const path = new Path2D(), n = p.length
  let len = 0
  for (let i = 0; i < n; i++) {
    const c = p[i], a = p[(i + n - 1) % n], b = p[(i + 1) % n], la = Math.hypot(a[0] - c[0], a[1] - c[1]) || 1, lb = Math.hypot(b[0] - c[0], b[1] - c[1]) || 1
    if (i || closed) len += la
    if (!closed && (i === 0 || i === n - 1)) { if (i) path.lineTo(c[0], c[1]); else path.moveTo(c[0], c[1]); continue }
    const k = Math.min(c[2] ?? r, la / 2, lb / 2), x = c[0] + ((a[0] - c[0]) * k) / la, y = c[1] + ((a[1] - c[1]) * k) / la
    if (i) path.lineTo(x, y)
    else path.moveTo(x, y)
    path.quadraticCurveTo(c[0], c[1], c[0] + ((b[0] - c[0]) * k) / lb, c[1] + ((b[1] - c[1]) * k) / lb)
  }
  if (closed) path.closePath()
  return { path, len }
}

const SOLID: number[] = []
/** Stroke the first `k` of an outline. */
export function plot(ctx: Ctx, o: Line, k = 1) {
  if (k <= 0) return
  if (k < 1) ctx.setLineDash([o.len * k, o.len * 2])
  ctx.stroke(o.path)
  if (k < 1) ctx.setLineDash(SOLID)
}
/** Widths and strengths that add up to a glow dying away over a dozen units, in steps too fine to see. */
const HALO = Array.from({ length: 10 }, (_, i) => { const at = (j: number) => 0.7 * (j + 1) ** 1.3, left = (r: number) => 0.26 * Math.exp(-r / 4); return [at(i) * 2, left(at(i)) - (i < 9 ? left(at(i + 1)) : 0)] })
/** Light off a line `w` wide, `u` to a unit: wide faint strokes, not a blur, since these are drawn anew every frame. */
export function spill(ctx: Ctx, o: Line, color: string, w: number, u: number, glow: number, k = 1) {
  if (glow <= 0.01 || k <= 0) return
  const was = ctx.globalAlpha
  ctx.strokeStyle = color; ctx.lineJoin = 'round'; ctx.lineCap = 'round'
  for (const [far, a] of HALO) { ctx.lineWidth = w + far * u; ctx.globalAlpha = was * Math.min(1, a * glow); plot(ctx, o, k) }
  ctx.globalAlpha = was; ctx.lineCap = 'butt'
}

const pictures = keep<Sheet>(8)
/** Something `w` by `h` that stands still, from the origin on, drawn once and kept as a picture with `pad` round it. `fit`: how large it is shown, where that is not plain from the frame. */
export function kept(ctx: Ctx, f: Frame, key: string, w: number, h: number, pad: number, fit: number, draw: (x: Ctx) => void) {
  // Shown larger or smaller, it goes by steps, or a card that grows would be drawn anew for every frame.
  const k = f.sight.k * (fit === 1 ? 1 : 2 ** (Math.ceil(Math.log2(Math.max(0.05, fit)) * 2) / 2))
  const cv = pictures(`${key}|${w.toFixed(1)} ${h.toFixed(1)} ${k}`, () => { const [s, x] = sheet((w + pad * 2) * k, (h + pad * 2) * k); x.setTransform(k, 0, 0, k, pad * k, pad * k); draw(x); return s })
  ctx.drawImage(cv as CanvasImageSource, -pad, -pad, cv.width / k, cv.height / k)
}

// -- arriving and leaving ---------------------------------------------------------------------------

/** How far in something is, and by which move: `q` runs from 0, not here, to 1, here. `since`: seconds since it was. */
export type Go = { k: Move['k']; q: number; out: boolean; t: number; since: number }
export const HERE: Go = { k: 'none', q: 1, out: false, t: 0, since: 99 }
export const going = (l: Layer, d: { a: number; b: number; t: number }): Go => (d.b > 0 ? { k: l.out.k, q: 1 - d.b, out: true, t: d.t, since: 99 } : { k: l.in.k, q: d.a, out: false, t: d.t, since: l.in.k === 'none' ? 99 : d.t - l.in.d })
/** One stretch of a move, for the things that come one after another. On the way out the last goes first. */
export const part = (g: Go, from: number, to: number): Go => ({ ...g, q: clamp((g.q - from) / (to - from)) })
/** In: nearly there at once, then a long settling. Out: off without waiting, and gone at speed. */
export const glide = (out: boolean, q: number) => (out ? 1 - (1 - q) ** 1.8 : ease('snap', q))
/** A tube striking: a flash, a gap, then light. */
export const tube = (q: number) => (q < 0.2 ? 0 : q < 0.26 ? (q - 0.2) / 0.06 : q < 0.36 ? 1 - ((q - 0.26) / 0.1) * 0.9 : q < 0.44 ? 0.1 + ((q - 0.36) / 0.08) * 0.75 : q < 0.6 ? 0.85 - ((q - 0.44) / 0.16) * 0.3 : Math.min(1, 0.55 + ((q - 0.6) / 0.25) * 0.45))

/** Bring a whole thing `w` by `h` in or out, its middle at the origin. Sets transform, clip and opacity: call it between save and restore. */
export function carry(ctx: Ctx, g: Go, w: number, h: number) {
  if (g.k === 'none' || g.q >= 1) return
  const e = glide(g.out, g.q), far = clamp(h * 0.3, 26, 110) * (1 - e)
  if (g.k === 'wipe') {
    const k = g.out ? g.q : 1 - (1 - g.q) ** 3, x = -w / 2 - 40 + (w + 80) * k, was = ctx.globalAlpha
    // The edge that uncovers it burns, and goes out as it arrives.
    ctx.globalAlpha = was * step(g.q, 0, 0.1) * (1 - step(g.q, 0.6, 1)); ctx.fillStyle = CREAM; ctx.fillRect(x, -h / 2 - 6, 2, h + 12); ctx.globalAlpha = was
    ctx.beginPath(); ctx.rect(-w / 2 - 40, -h / 2 - 40, (w + 80) * k, h + 80); ctx.clip()
    return
  }
  if (g.k === 'flicker') { ctx.globalAlpha *= tube(g.q); return }
  if (g.k === 'rise') ctx.translate(0, far)
  else if (g.k === 'drop') ctx.translate(0, -far)
  else if (g.k === 'left') ctx.translate(-far * 2, 0)
  else if (g.k === 'right') ctx.translate(far * 2, 0)
  else if (g.k === 'scale') { const s = lerp(0.8, 1, e); ctx.scale(s, s) }
  ctx.globalAlpha *= step(g.q, 0, g.out ? 1 : 0.7)
}

/** Move to where a layer stands, turned and sized. Gives the box of what is drawn there: `cx`, `cy` its middle from that place. */
export function place(ctx: Ctx, l: Layer, f: Frame, x?: number, y?: number) {
  const v = reader(l, f.t), px = x ?? (v<number>('x') / 100) * f.sight.W, py = y ?? (v<number>('y') / 100) * f.sight.H, s = v<number>('scale'), rot = (v<number>('rot') * Math.PI) / 180
  ctx.translate(px, py)
  if (rot) ctx.rotate(rot)
  if (s !== 1) ctx.scale(s, s)
  ctx.globalAlpha *= clamp(v<number>('alpha'))
  if (Array.isArray(l.p.y) || Array.isArray(l.p.scale)) loose(ctx)
  return { s, box: (w: number, h: number, cx = 0, cy = 0): Box => { const c = Math.cos(rot), n = Math.sin(rot); return { x: px + (cx * c - cy * n) * s, y: py + (cx * n + cy * c) * s, w: w * s, h: h * s, rot: v<number>('rot') } } }
}

/** What comes and goes with what is in view fades by hand: up in a quarter of a second, down a little faster. Where nothing leads up to a frame, it is where it would settle. */
export function fade(f: Frame, key: string, on: boolean): number {
  const { memory, dt } = f.sight, was = memory.get(key) as number | undefined
  const now = dt === null || was === undefined ? +on : clamp(was + (on ? dt / 0.26 : -dt / 0.2))
  memory.set(key, now)
  return now * now * (3 - 2 * now)
}
