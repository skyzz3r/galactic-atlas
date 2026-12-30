/** Interface frames: the instruments the galaxy is looked at through. Their scales move because the camera does. */
import { AURE, BODY, RED, TAU, TITLE, aurebesh, capOf, clamp, css, keep, kept, lerp, mix, part, plot, poly, reader, rnd, see, seedOf, spill, step, tube, wide, type Frame, type Line, type Painter, type Pt } from './kit.ts'
import type { Layer } from '../model.ts'
import { block, figures, write } from './text.ts'
import { figure } from './titles.ts'
import type { Ctx } from './types.ts'

const made = keep<Line>(80), painted = keep<Path2D>(60)
/** A unit is a pixel of the app's own glass, a third larger: this is seen from further off. */
const U = 1.35
/** Heading of the camera, degrees clockwise from the top of the map; and height above the disc, 0 beside a world to 1 over the whole galaxy, by equal steps of zoom. */
const heading = (f: Frame) => (((-f.sight.pose.az * 360) / TAU) % 360 + 360) % 360
const height = (f: Frame) => clamp(Math.log(Math.max(1, f.sight.pose.d)) / Math.log(640))

type Look = {
  ctx: Ctx; f: Frame; W: number; H: number; /** The margin, and the line weight. */ m: number; w: number
  color: string; accent: string; glow: number; scales: boolean; ticks: boolean; read: boolean; seed: number
  /** How far the outlines are plotted; whether the heavy parts have struck; how far the fine ones are up. */
  pen: number; lamp: number; fine: number
  /** What a picture of the parts that stand still depends on, once they do; null while they arrive, or are changed over time. */
  settled: string | null
}
/** The parts that stand still are many soft strokes the size of the frame. At rest they are drawn once and kept as a picture. */
function still(k: Look, draw: (k: Look) => void) {
  if (k.settled === null) { draw(k); return }
  kept(k.ctx, k.f, k.settled, k.W, k.H, 0, 1, (ctx) => draw({ ...k, ctx }))
}
/** An outline of the frame, `u` strong at weight 1. */
function line(k: Look, o: Line, a = 0.5, u = 1.25) {
  const { ctx } = k, was = ctx.globalAlpha
  ctx.globalAlpha = was * a; spill(ctx, o, k.color, u * U * k.w, U, k.glow * 0.7, k.pen)
  ctx.strokeStyle = k.color; ctx.lineWidth = u * U * k.w; ctx.lineJoin = 'round'; plot(ctx, o, k.pen); ctx.globalAlpha = was
}
/** The heavy parts strike like tubes, and give off the light. */
function heavy(k: Look, o: Line, u = 4.2) {
  const { ctx } = k, was = ctx.globalAlpha
  if (k.lamp <= 0) return
  ctx.globalAlpha = was * k.lamp; spill(ctx, o, mix(k.color, '#4fb4ff', 0.4), u * U * k.w, U * 1.1, k.glow * 1.9)
  ctx.strokeStyle = k.color; ctx.lineWidth = u * U * k.w; ctx.lineJoin = 'round'; plot(ctx, o); ctx.globalAlpha = was
}
function strokes(k: Look, p: Path2D, a: number, u = 1.2, color = k.color) { const { ctx } = k, was = ctx.globalAlpha; ctx.globalAlpha = was * a * k.fine; ctx.strokeStyle = color; ctx.lineWidth = u * U * k.w; ctx.stroke(p); ctx.globalAlpha = was }
function pointer(k: Look, x: number, y: number, way: number, s = 1) { const { ctx } = k, was = ctx.globalAlpha; ctx.globalAlpha = was * k.fine; ctx.fillStyle = k.accent; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(way) * 9 * U * s - Math.sin(way) * 5.5 * U * s, y + Math.sin(way) * 9 * U * s + Math.cos(way) * 5.5 * U * s); ctx.lineTo(x + Math.cos(way) * 9 * U * s + Math.sin(way) * 5.5 * U * s, y + Math.sin(way) * 9 * U * s - Math.cos(way) * 5.5 * U * s); ctx.fill(); ctx.globalAlpha = was }
function small(k: Look, t: string, x: number, y: number, align: number, size: number, a = 0.75, font = BODY, weight: number = 500, color = k.color) { const { ctx } = k, was = ctx.globalAlpha; ctx.globalAlpha = was * a * k.fine; ctx.fillStyle = color; ctx.font = css(font, weight, size); ctx.fillText(t, x - wide(font, weight, t) * size * align, y + capOf(font, weight) * size * 0.5); ctx.globalAlpha = was }

/** The square of the grid under the middle of the view: `cellAt` of galaxy/overlays.ts, which would bring Three along. */
const square = ({ atlas: { meta: m }, sight: { pose: p } }: Frame) => { const c = Math.floor(p.x / m.unit - m.colShift + m.cx), r = Math.floor(p.z / m.unit - m.firstRow + m.cy); return c < 0 || r < 0 || c >= m.plate.grid.columns || r >= m.plate.grid.rows ? 'None' : `${String.fromCharCode(65 + c)}-${r + m.firstRow}` }
/** What the instruments read, each in a place of a fixed width so that nothing shifts as it counts: its name, its value, its unit. */
const readings = (f: Frame): [string, string, string, string][] => {
  const p = f.sight.pose, ly = p.d * 500
  return [['Grid', square(f), '', 'M-20'], ['Distance', figure(ly >= 1000 ? Math.round(ly / 100) * 100 : Math.round(ly / 10) * 10), 'light years', '000,000'], ['Heading', `${String(Math.round(heading(f)) % 360).padStart(3, '0')}\u00b0`, '', '000\u00b0']]
}
/** One reading, from `x` on, or up to it. Returns how wide it is. */
function reading(k: Look, [name, value, unit, widest]: [string, string, string, string], x: number, y: number, size: number, right = false, dry = false): number {
  const vf = { font: TITLE, weight: 700, size }, sf = { font: BODY, weight: 500, size: size * 0.68 }, gap = size * 0.4, n = block(name, sf), v = figures(value, vf), u = unit ? block(unit, sf) : null, room = Math.max(figures(widest, vf).w, v.w), w = n.w + gap + room + (u ? gap * 0.8 + u.w : 0), x0 = right ? x - w : x
  if (dry) return w
  const { ctx } = k, was = ctx.globalAlpha
  ctx.globalAlpha = was * k.fine
  write(ctx, n, x0, y, 'left', { color: mix(k.color, '#000000', 0.25), shadow: 0.7 }); write(ctx, v, x0 + n.w + gap, y, 'left', { color: k.color, shadow: 0.7 }); if (u) write(ctx, u, x0 + n.w + gap * 1.8 + v.w, y, 'left', { color: mix(k.color, '#000000', 0.25), shadow: 0.7 })
  ctx.globalAlpha = was
  return w
}
/** All of them on one line about `x`, no wider than `max`. */
function readouts(k: Look, x: number, y: number, max: number) {
  const list = readings(k.f), gap = 34 * U, all = (s: number) => list.reduce((n, r) => n + reading(k, r, 0, 0, s, false, true), gap * (list.length - 1) * (s / (17 * U)))
  let size = 17 * U
  size *= Math.min(1, max / all(size))
  let at = x - all(size) / 2
  for (const r of list) at += reading(k, r, at, y, size) + (gap * size) / (17 * U)
}

/** Ticks up a side, long at every tenth: the scale of a height. */
const ladder = (x: number, y0: number, y1: number, n: number, way: number, s = 1) => painted(`ladder ${x} ${y0} ${y1} ${n} ${way} ${s}`, () => { const p = new Path2D(); for (let i = 0; i <= n; i++) { const y = lerp(y0, y1, i / n); p.moveTo(x, y); p.lineTo(x + way * U * s * (i % 10 ? (i % 5 ? 5 : 8.5) : 14), y) } return p })
/** A band of ticks that runs past a mark as the camera turns, up or along. `len` shows `span` degrees; `face` writes at every thirtieth. */
function tape(k: Look, x: number, y: number, len: number, span: number, up: boolean, way: number, s = 1) {
  const { ctx, f } = k, now = heading(f), px = len / span, was = ctx.globalAlpha, real = up && aurebesh(), p = new Path2D(), size = (real ? 9 : 11) * U * s
  ctx.fillStyle = k.color; ctx.font = real ? css(AURE, 400, size) : css(BODY, 500, size)
  for (let d = Math.ceil((now - span / 2) / 5) * 5; d <= now + span / 2; d += 5) {
    const at = (d - now) * px, edge = 1 - step(Math.abs(at) / (len / 2), 0.72, 1), deg = ((d % 360) + 360) % 360, l = (deg % 30 ? (deg % 10 ? 5 : 8) : 13) * U * s
    if (edge <= 0.02) continue
    if (up) { p.moveTo(x, y + at); p.lineTo(x + way * l * Math.sqrt(edge), y + at) } else { p.moveTo(x + at, y); p.lineTo(x + at, y + way * l * Math.sqrt(edge)) }
    if (deg % 30) continue
    const t = real ? 'ABCDEFGHIJKLMNOPQRSTUVWX'[(deg / 30) * 2] : String(deg).padStart(3, '0'), w = wide(real ? AURE : BODY, real ? 400 : 500, t) * size
    ctx.globalAlpha = was * k.fine * edge * 0.75
    if (up) ctx.fillText(t, way < 0 ? x - 19 * U * s - w : x + 19 * U * s, y + at + size * 0.35); else ctx.fillText(t, x + at - w / 2, y + way * (19 * U * s) + (way > 0 ? size * 0.72 : 0))
  }
  ctx.globalAlpha = was
  strokes(k, p, 0.55)
}

// -- the app's glass --------------------------------------------------------------------------

function atlas(k: Look) {
  const { W, H, m, f } = k, u = U, x = 9 * u, top = H * 0.3, bot = H * 0.7, n1 = Math.min(118 * u, W * 0.15), n2 = Math.min(330 * u, W * 0.27), d = 10 * u, c = 30 * u, key = `${W} ${H} ${m}`
  still(k, (k) => {
    for (const s of [0, 1]) {
      const q = (v: number) => (s ? W - v : v)
      line(k, made(`atlas ${s} ${key}`, () => poly([[W / 2, m + d], [q(W / 2 - n1 + d), m + d], [q(W / 2 - n1), m], [q(m + c), m], [q(m), m + c], [q(m), top - 26 * u], [q(m + x), top - 26 * u + x], [q(m + x), bot + 26 * u - x], [q(m), bot + 26 * u], [q(m), H - m - c], [q(m + c), H - m], [q(W / 2 - n2), H - m], [q(W / 2 - n2 + d), H - m - d], [W / 2, H - m - d]], 3 * u, false)))
      heavy(k, made(`atlas top ${s} ${key}`, () => poly([[q(m), m + 96 * u], [q(m), m + c], [q(m + c), m], [q(m + 104 * u), m]], 0, false)))
      heavy(k, made(`atlas foot ${s} ${key}`, () => poly([[q(m), H - m - 84 * u], [q(m), H - m - c], [q(m + c), H - m], [q(m + 84 * u), H - m]], 0, false)))
    }
    if (k.ticks) {
      // A ruler along the sill, thinning out from the middle, and a short one at the head.
      strokes(k, painted(`atlas sill ${key}`, () => { const p = new Path2D(), r = n2 - d - 16 * u; for (let i = -40; i <= 40; i++) { const at = W / 2 + (r * i) / 40; p.moveTo(at, H - m - d + 4 * u); p.lineTo(at, H - m - d + (i % 10 ? (i % 5 ? 7 : 9) : 12) * u) } for (let i = -12; i <= 12; i++) { const at = W / 2 + ((n1 - d - 14 * u) * i) / 12; p.moveTo(at, m + d - 4 * u); p.lineTo(at, m + d - (i % 6 ? 7 : 10) * u) } return p }), 0.5)
    }
    if (k.scales) strokes(k, ladder(m + x + 4 * u, top, bot, 40, 1), 0.5)
  })
  if (k.scales) {
    pointer(k, m + x + 21 * u, bot - height(f) * (bot - top), 0)
    tape(k, W - m - x - 4 * u, H / 2, bot - top, 150, true, -1)
    pointer(k, W - m - x + 3 * u, H / 2, 0, 0.8)
  }
  if (k.read) readouts(k, W / 2, H - m - d - 14 * u, Math.min(n2 * 2.4, W - m * 2 - 150 * u))
}

// -- corners -----------------------------------------------------------------------------------------

function corners(k: Look) {
  const { W, H, m } = k, u = U, arm = Math.min(W, H) * 0.13, c = 16 * u, key = `${W} ${H} ${m}`
  still(k, (k) => {
    for (const i of [0, 1]) for (const j of [0, 1]) {
      const x = (v: number) => (i ? W - m - v : m + v), y = (v: number) => (j ? H - m - v : m + v)
      line(k, made(`corner ${i}${j} ${key}`, () => poly([[x(arm), y(0)], [x(c), y(0)], [x(0), y(c)], [x(0), y(arm)]], 0, false)), 0.6)
      heavy(k, made(`elbow ${i}${j} ${key}`, () => poly([[x(arm * 0.42), y(0)], [x(c), y(0)], [x(0), y(c)], [x(0), y(arm * 0.42)]], 0, false)), 4)
      if (k.ticks) strokes(k, painted(`corner ticks ${i}${j} ${key}`, () => { const p = new Path2D(); for (let n = 0; n <= 10; n++) { const v = lerp(arm * 0.5, arm, n / 10), l = (n % 5 ? 4 : 8) * u; p.moveTo(x(v), y(4 * u)); p.lineTo(x(v), y(4 * u + l)); p.moveTo(x(4 * u), y(v)); p.lineTo(x(4 * u + l), y(v)) } return p }), 0.5)
    }
    // The middle of each side, for lining a subject up.
    strokes(k, painted(`sides ${key}`, () => { const p = new Path2D(), l = 14 * u; p.moveTo(W / 2, m); p.lineTo(W / 2, m + l); p.moveTo(W / 2, H - m); p.lineTo(W / 2, H - m - l); p.moveTo(m, H / 2); p.lineTo(m + l, H / 2); p.moveTo(W - m, H / 2); p.lineTo(W - m - l, H / 2); return p }), 0.7, 1.6)
  })
  if (k.scales) { const y = H - m - 20 * u; tape(k, W / 2, y, Math.min(W * 0.3, 420 * u), 110, false, -1); pointer(k, W / 2, y + 3 * u, TAU / 4, 0.8) }
  if (k.read) {
    const [grid, far, head] = readings(k.f), s = Math.min(17 * U, W * 0.02), in1 = c + 14 * u
    reading(k, grid, m + in1, m + in1 + s * 0.7, s); reading(k, head, W - m - in1, m + in1 + s * 0.7, s, true); reading(k, far, m + in1, H - m - in1, s)
  }
}

// -- a targeting computer -------------------------------------------------------------------------------

function target(k: Look) {
  const { ctx, W, H, m, f } = k, u = U, S = Math.min(W, H), cx = W / 2, cy = H / 2, key = `${W} ${H} ${m}`, x0 = m + 20 * u, y0 = m + 20 * u, X = cx - x0, Y = cy - y0, was = ctx.globalAlpha, zoom = height(f), t = f.t
  // The shaft everything runs down: rules from the frame to a window in the middle, which stays clear for the picture.
  const ix = S * 0.2, iy = S * 0.15, c = 34 * u, h = S * 0.075, j = S * 0.02, edge = made(`target ${key}`, () => poly([[x0 + c, y0], [cx - 70 * u, y0], [cx - 60 * u, y0 + 10 * u], [cx + 60 * u, y0 + 10 * u], [cx + 70 * u, y0], [W - x0 - c, y0], [W - x0, y0 + c], [W - x0, H - y0 - c], [W - x0 - c, H - y0], [x0 + c, H - y0], [x0, H - y0 - c], [x0, y0 + c]], 2 * u))
  const shaft = (k: Look, p: Path2D, w: number) => {
    const { ctx } = k, off = ctx.createRadialGradient(cx, cy, S * 0.17, cx, cy, Math.hypot(X, Y) * 0.96)
    off.addColorStop(0, see(k.color, 0)); off.addColorStop(0.3, see(k.color, 0.16)); off.addColorStop(1, see(k.color, 0.7))
    ctx.save(); ctx.clip(edge.path); ctx.globalAlpha *= k.fine; ctx.strokeStyle = off; ctx.lineWidth = w * u * k.w; ctx.stroke(p); ctx.restore()
  }
  still(k, (k) => {
      if (k.ticks) shaft(k, painted(`shaft ${key}`, () => {
        const p = new Path2D(), ray = (a: number, b: number) => { p.moveTo(cx + a * X, cy + b * Y); p.lineTo(cx + a * ix, cy + b * iy) }
        for (let i = -5; i <= 5; i++) ray(i / 5, 1)
        for (const s of [-1, 1]) { for (const b of [-0.34, 0, 0.34, 0.67]) ray(s, b); ray(s, -1) }
        return p
      }), 1.1)
      line(k, edge, 0.75, 1.6)
      for (const s of [-1, 1]) heavy(k, made(`target side ${s} ${key}`, () => poly([[cx + s * (X - 90 * u), H - y0], [cx + s * (X - c), H - y0], [cx + s * X, H - y0 - c], [cx + s * X, H - y0 - 110 * u]], 0, false)))
      strokes(k, painted(`diamond ${key}`, () => { const p = new Path2D(), r = S * 0.012; p.moveTo(cx, cy - r); p.lineTo(cx + r, cy); p.lineTo(cx, cy + r); p.lineTo(cx - r, cy); p.closePath(); for (const s of [-1, 1]) { p.moveTo(cx, cy + s * r * 2.4); p.lineTo(cx, cy + s * (h + j)) } return p }), 0.9, 1.4)
  })
  if (k.ticks) {
    // Frames of the shaft come towards you, faster as you go down.
    const p = new Path2D(), run = (((t * 0.22 - Math.log(f.sight.pose.d) * 1.6) % 1) + 1) % 1
    for (let i = 0; i < 8; i++) { const z = (i + run) / 8, q = z ** 2.4, a = lerp(ix, X, q), b = lerp(iy, Y, q); p.moveTo(cx - a, cy - b * 0.34); p.lineTo(cx - a, cy + b); p.lineTo(cx + a, cy + b); p.lineTo(cx + a, cy - b * 0.34) }
    shaft(k, p, 1.3)
  }
  // Two jaws close on the middle as the camera nears.
  const gap = lerp(S * 0.055, S * 0.3, zoom) / Math.max(0.2, k.pen)
  ctx.lineCap = 'butt'
  for (const s of [-1, 1]) {
    const o = poly([[cx + s * gap, cy - h], [cx + s * (gap + j), cy - h], [cx + s * (gap + j), cy + h], [cx + s * gap, cy + h]], 0, false)
    ctx.globalAlpha = was * k.lamp; spill(ctx, o, k.accent, 2.4 * u * k.w, u, k.glow * 1.6); ctx.strokeStyle = k.accent; ctx.lineWidth = 2.4 * u * k.w; plot(ctx, o)
    ctx.fillStyle = k.accent; ctx.beginPath(); ctx.moveTo(cx + s * (gap - 4 * u), cy); ctx.lineTo(cx + s * (gap + j), cy - j * 0.62); ctx.lineTo(cx + s * (gap + j), cy + j * 0.62); ctx.fill(); ctx.globalAlpha = was
  }
  if (k.scales) {
    // Range on the left, running down past its mark, by equal steps of zoom.
    const len = Math.min(H * 0.42, 420 * u), lx = x0 + 26 * u, e = Math.log10(f.sight.pose.d * 500), per = len / 2.2, p = new Path2D()
    for (let q = Math.floor((e - 1.2) * 10); q <= (e + 1.2) * 10; q++) {
      const at = (e - q / 10) * per, edge = 1 - step(Math.abs(at) / (len / 2), 0.75, 1), deep = ((q % 10) + 10) % 10
      if (edge <= 0.02) continue
      p.moveTo(lx, cy + at); p.lineTo(lx + (deep ? (deep === 5 ? 10 : 6) : 17) * u * Math.sqrt(edge), cy + at)
      if (!deep) small(k, figure(10 ** (q / 10)), lx + 23 * u, cy + at, 0, 12.5 * u, 0.85 * edge, TITLE, 700)
    }
    strokes(k, p, 0.7); pointer(k, lx - 3 * u, cy, TAU / 2, 0.9)
    // Signal strength on the right: bars that never quite rest.
    const n = 22, bx = W - x0 - 22 * u, bh = len / n, beat = t * 7
    for (let i = 0; i < n; i++) { const a = rnd(k.seed + i, Math.floor(beat)), b = rnd(k.seed + i, Math.floor(beat) + 1), v = lerp(a, b, beat % 1), q = 1 - Math.abs(i / (n - 1) - 0.5) * 1.5, wd = (6 + 34 * v * q) * u; ctx.globalAlpha = was * k.fine * 0.8; ctx.fillStyle = v * q > 0.62 ? k.accent : k.color; ctx.fillRect(bx - wd, cy - len / 2 + i * bh, wd, bh * 0.5) }
    ctx.globalAlpha = was
  }
  if (k.read) readouts(k, cx, H - y0 - 18 * u, X * 2 - 240 * u)
}

// -- a round scope ------------------------------------------------------------------------------------------

function scope(k: Look) {
  const { ctx, W, H, m, f } = k, u = U, cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - m - 8 * u, inner = R - 30 * u
  still(k, (k) => {
    const { ctx } = k, was = ctx.globalAlpha
    // Dark all round, and darker towards the edge of the glass, as down a tube.
    const shade = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R)
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(0.55, 'rgba(0,0,0,.1)'); shade.addColorStop(0.85, 'rgba(0,0,0,.45)'); shade.addColorStop(1, 'rgba(0,0,0,.82)')
    ctx.globalAlpha = was * Math.min(1, k.fine * 1.4)
    ctx.fillStyle = shade; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill()
    ctx.fillStyle = '#020305'; ctx.beginPath(); ctx.rect(-2, -2, W + 4, H + 4); ctx.arc(cx, cy, R, 0, TAU, true); ctx.fill('evenodd')
    // A little light caught on the rim of the lens.
    const rim = ctx.createLinearGradient(cx - R, cy - R, cx + R * 0.6, cy + R)
    rim.addColorStop(0, see(k.color, 0.5)); rim.addColorStop(0.4, see(k.color, 0.04)); rim.addColorStop(0.8, see(k.color, 0.03)); rim.addColorStop(1, see(k.color, 0.28))
    ctx.strokeStyle = rim; ctx.lineWidth = 7 * u; ctx.beginPath(); ctx.arc(cx, cy, R + 4 * u, 0, TAU); ctx.stroke(); ctx.globalAlpha = was
    const arc = (r: number, a: number, b: number): Line => { const path = new Path2D(); path.arc(cx, cy, r, a, b); return { path, len: Math.abs(b - a) * r } }
    line(k, arc(R, -TAU / 4, (TAU * 3) / 4), 0.85, 1.4)
    for (let i = 0; i < 4; i++) heavy(k, arc(R, (i / 4) * TAU + TAU / 8 - 0.13, (i / 4) * TAU + TAU / 8 + 0.13), 4.4)
    if (k.ticks) strokes(k, painted(`ring ${W} ${H} ${m}`, () => { const p = new Path2D(); for (let d = 0; d < 360; d += 2) { const a = (d / 360) * TAU, l = (d % 30 ? (d % 10 ? 5 : 9) : 15) * u, r = R - 5 * u; p.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); p.lineTo(cx + Math.cos(a) * (r - l), cy + Math.sin(a) * (r - l)) } return p }), 0.6)
    if (k.scales) strokes(k, ladder(cx, cy - R * 0.5, cy + R * 0.5, 40, 1, 0.8), 0.45)
    const cross = painted(`cross ${W} ${H} ${m}`, () => { const p = new Path2D(), g = R * 0.055; for (const s of [-1, 1]) { p.moveTo(cx + s * g, cy); p.lineTo(cx + s * R * 0.62, cy); p.moveTo(cx, cy + s * g); p.lineTo(cx, cy + s * R * 0.62); for (let i = 1; i <= 10; i++) { const x = cx + (s * R * 0.62 * i) / 10, l = (i % 5 ? 4 : 9) * u; p.moveTo(x, cy - l); p.lineTo(x, cy + l) } } return p })
    strokes(k, cross, 0.6, 1.1)
    ctx.globalAlpha = was * k.fine; ctx.fillStyle = k.accent; ctx.beginPath(); ctx.arc(cx, cy, 2.6 * u * Math.sqrt(k.w), 0, TAU); ctx.fill(); ctx.globalAlpha = was
  })
  if (k.scales) {
    // The card of the compass turns inside the ring; the mark at the top stays.
    const now = heading(f), r = inner - 10 * u
    for (let d = 0; d < 360; d += 30) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(((d - now) / 360) * TAU); small(k, String(d).padStart(3, '0'), 0, -r, 0.5, 13 * u, 0.9, TITLE, 700); ctx.restore() }
    pointer(k, cx, cy - R + 21 * u, -TAU / 4)
    // And how high it stands, along the upright of the cross.
    pointer(k, cx - 4 * u, cy + R * lerp(0.5, -0.5, height(f)), TAU / 2, 0.9)
  }
  if (k.read) readouts(k, cx, cy + R * 0.71, R * 0.82)
}

// -- a ship's bridge -----------------------------------------------------------------------------------------

function bridge(k: Look) {
  const { ctx, W, H, m, f } = k, u = U, S = Math.min(W, H), tall = H > W, key = `${W} ${H} ${m}`, was = ctx.globalAlpha, t = f.t, up = Math.min(1, k.fine * 1.6)
  // One wide window and one to each side, cut out of a dark hull. The margin sets how thick the hull is.
  const head = S * 0.05 + m * 1.6, sill = S * (tall ? 0.2 : 0.15) + m * 1.2, th = S * 0.017 + m * 0.35, a = W * (tall ? 0.16 : 0.235), b = W * (tall ? 0.085 : 0.15), yb = H - sill, drop = S * 0.05
  const panes: Pt[][] = [
    [[a, head + 14 * u], [a + 40 * u, head], [W / 2 - 90 * u, head], [W / 2 - 78 * u, head + 12 * u], [W / 2 + 78 * u, head + 12 * u], [W / 2 + 90 * u, head], [W - a - 40 * u, head], [W - a, head + 14 * u], [W - b, yb], [b, yb]],
    [[-40, head + drop * 1.5], [a - th * 2 - 16 * u, head + 10 * u], [a - th * 2, head + 26 * u], [b - th * 2, yb], [-40, yb + drop]],
    [[W + 40, head + drop * 1.5], [W - a + th * 2 + 16 * u, head + 10 * u], [W - a + th * 2, head + 26 * u], [W - b + th * 2, yb], [W + 40, yb + drop]],
  ]
  const glass = panes.map((p, i) => made(`pane ${i} ${key}`, () => poly(p, (i ? 10 : 18) * u))), hull = painted(`hull ${key}`, () => { const p = new Path2D(); p.rect(-60, -60, W + 120, H + 120); for (const g of glass) p.addPath(g.path); return p })
  // A scale for the height, on the strut to the left, along its slope.
  const y0 = lerp(head, yb, 0.22), y1 = lerp(head, yb, 0.82), slope = (y: number) => lerp(a, b, (y - head) / (yb - head)) - th * 2 + 5 * u, strut = painted(`strut ${key}`, () => { const p = new Path2D(); for (let i = 0; i <= 30; i++) { const y = lerp(y0, y1, i / 30); p.moveTo(slope(y), y); p.lineTo(slope(y) + (i % 10 ? (i % 5 ? 4 : 7) : 11) * u, y) } return p })
  const dy = yb + sill * 0.3, hump = sill * 0.16, d1 = W * (tall ? 0.3 : 0.33), desk = made(`desk ${key}`, () => poly([[-30, dy + hump], [W * 0.05, dy + hump * 0.4], [d1 - 40 * u, dy], [d1, dy + hump * 1.5], [W - d1, dy + hump * 1.5], [W - d1 + 40 * u, dy], [W * 0.95, dy + hump * 0.4], [W + 30, dy + hump]], 6 * u, false)), body = painted(`desk body ${key}`, () => { const p = new Path2D(desk.path); p.lineTo(W + 30, H + 60); p.lineTo(-30, H + 60); p.closePath(); return p })
  still(k, (k) => {
    const { ctx } = k, was = ctx.globalAlpha
    ctx.globalAlpha = was * up
    kept(ctx, f, `hull ${m} ${k.color} ${k.glow}`, W, H, 0, 1, (x) => {
      const steel = x.createLinearGradient(0, 0, 0, H)
      steel.addColorStop(0, '#05070b'); steel.addColorStop(head / H, '#0b1017'); steel.addColorStop(0.5, '#080c12'); steel.addColorStop(yb / H, '#0e141c'); steel.addColorStop(1, '#020305')
      x.fillStyle = steel; x.fill(hull, 'evenodd'); x.clip(hull, 'evenodd'); x.strokeStyle = k.color
      // What is outside lights the edges of the hull that face it, and dies away over the metal.
      for (const g of glass) for (let i = 1; i <= 22; i++) { x.lineWidth = 2.1 * i * u; x.globalAlpha = 0.012 * (0.35 + k.glow) * (1.7 - i / 22); x.stroke(g.path) }
    })
    ctx.globalAlpha = was
    glass.forEach((g, i) => line({ ...k, glow: k.glow * 0.5 }, g, i ? 0.34 : 0.6, 1.3))
    // Seams and panels in the hull.
    strokes(k, painted(`seams ${key}`, () => {
      const p = new Path2D(), l = (...q: number[]) => { p.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) p.lineTo(q[i], q[i + 1]) }
      l(0, head * 0.42, W * 0.3, head * 0.42, W * 0.32, head * 0.62, W * 0.68, head * 0.62, W * 0.7, head * 0.42, W, head * 0.42)
      for (const s of [0, 1]) { const q = (v: number) => (s ? W - v : v); l(q(a - th), 0, q(a - th), head * 0.42); l(q(a - th), head + 20 * u, q(b - th), yb - 4 * u); l(q(W * 0.36), head * 0.62, q(W * 0.36), head) }
      return p
    }), 0.13, 1)
    // The desk in front of it all, with its own light.
    ctx.globalAlpha = was * up; ctx.fillStyle = '#030508'; ctx.fill(body); ctx.globalAlpha = was
    line(k, desk, 0.42, 1.4)
    if (k.ticks) strokes(k, painted(`desk ticks ${key}`, () => { const p = new Path2D(); for (let i = 0; i <= 60; i++) { const x = lerp(d1 + 24 * u, W - d1 - 24 * u, i / 60); p.moveTo(x, dy + hump * 1.5 + 5 * u); p.lineTo(x, dy + hump * 1.5 + (i % 10 ? (i % 5 ? 8 : 11) : 15) * u) } return p }), 0.45, 1)
    if (k.scales) strokes(k, strut, 0.5, 1)
  })
  if (k.ticks) {
    // Lamps, in rows. A few are red, and now and then one changes.
    const n = Math.round((d1 / (15 * u)) * 0.72), y = dy + hump * 1.5
    for (const s of [0, 1]) for (let r = 0; r < 3; r++) for (let i = 0; i < n; i++) {
      const h = rnd(k.seed + r * 97 + s * 31, i)
      if (h < 0.3) continue
      const x = d1 * 0.12 + (i / n) * d1 * 0.8, lx = s ? W - x : x, red = h > 0.88, on = rnd(k.seed + i, r + s * 7 + Math.floor(t * 0.7 + h * 9)) > 0.24
      ctx.globalAlpha = was * k.fine * (on ? 0.85 : 0.2) * (r === 1 ? 0.8 : 1); ctx.fillStyle = red ? k.accent : k.color; ctx.fillRect(lx - 3.6 * u, y + r * 9 * u + 6 * u, (h > 0.6 ? 7 : 3.6) * u, 2.8 * u)
    }
    ctx.globalAlpha = was
  }
  if (k.scales) {
    tape({ ...k, w: k.w * 0.9 }, W / 2, head * 0.62 + 3 * u, Math.min(150 * u, W * 0.24), 70, false, 1, Math.min(0.8, head / (56 * u))); pointer(k, W / 2, head * 0.62 + 1 * u, -TAU / 4, 0.7)
    const y = lerp(y1, y0, height(f)); pointer(k, slope(y) + 13 * u, y, 0, 0.75)
  }
  if (k.read) readouts(k, W / 2, dy + hump * 1.5 + 34 * u, W - d1 * 2 - 20 * u)
}

/** How far in from each side the instruments reach, for names to keep clear of them: across, from the top and from the foot. */
export function rimOf(l: Layer, f: Frame): [number, number, number] {
  const v = reader(l, f.t), look = v<string>('look'), { W, H } = f.sight, S = Math.min(W, H), m = (v<number>('inset') / 100) * S, read = v<boolean>('read') ? 24 * U : 0
  if (look === 'scope') { const R = S / 2 - m - 40 * U; return [W / 2 - R, H / 2 - R, H / 2 - R] }
  if (look === 'bridge') return [0, S * 0.05 + m * 1.6, S * (H > W ? 0.2 : 0.15) + m * 1.2]
  if (look === 'target') return [m + 26 * U, m + 34 * U, m + 26 * U + read]
  if (look === 'corners') return [m + 14 * U, m + 14 * U, m + (v<boolean>('scales') ? 46 : 14) * U]
  return [m + (v<boolean>('scales') ? 42 : 14) * U, m + 24 * U, m + 26 * U + read]
}

const LOOKS: Record<string, (k: Look) => void> = { atlas, target, corners, scope, bridge }

export const hud: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), look = v<string>('look'), { W, H } = f.sight
  // Nobody has chosen the colour of a targeting computer: then it glows amber, as they do.
  const color = l.p.color === undefined && look === 'target' ? '#ffa53a' : v<string>('color'), plots = g.k !== 'none' && g.k !== 'fade' && g.k !== 'flicker' && g.k !== 'blur' && g.k !== 'scale'
  ctx.globalAlpha *= clamp(v<number>('alpha')) * (plots ? 1 : g.k === 'flicker' ? tube(g.q) : step(g.q, 0, 1))
  if (ctx.globalAlpha <= 0.003) return null
  // It closes on the picture from just outside.
  if (g.k === 'scale') { const s = lerp(1.12, 1, 1 - (1 - g.q) ** 3); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2) }
  const rest = !plots || g.q >= 1, keyed = ['color', 'accent', 'weight', 'inset', 'glow'].some((x) => Array.isArray(l.p[x])), m = (v<number>('inset') / 100) * Math.min(W, H)
  LOOKS[look]?.({ ctx, f, W, H, m, w: v('weight'), color, accent: v('accent') ?? RED, glow: v('glow'), scales: v('scales'), ticks: v('ticks'), read: v('read'), seed: seedOf(l.id), pen: plots ? step(part(g, 0, 0.72).q, 0, 1) : 1, lamp: plots ? tube(part(g, 0.45, 1).q) : 1, fine: plots ? step(part(g, 0.45, 1).q, 0, 1) : 1, settled: rest && !keyed ? [look, m, color, v('accent'), v('weight'), v('glow'), v('scales'), v('ticks')].join(' ') : null })
  return null
}
