/** Pictures, plain shapes and the badge. */
import type { Layer, Spot } from '../model.ts'
import { LETTERS, RIM, H as LOGO_H, W as LOGO_W } from '../../ui/logo.ts'
import { ICE, TAU, carry, clamp, exact, glide, keep, lerp, part, place, plot, poly, reader, see, sheet, spill, step, type Frame, type Go, type Line, type Painter, type Pt, type Sheet } from './kit.ts'
import { find } from './map.ts'
import { outside } from './names.ts'
import { cutShape } from './titles.ts'
import type { Ctx, Pic } from './types.ts'

let rough: [Sheet, Ctx] | undefined
/**
 * Something `w` by `h`, from the origin on, coming into focus. It is drawn at a fraction of its size and stretched
 * smooth, which looks out of focus and costs next to nothing; the sharp one takes over at the end.
 */
export function defocus(ctx: Ctx, f: Frame, g: Go, w: number, h: number, draw: (x: Ctx) => void) {
  const e = 1 - (1 - g.q) ** 2, soft = 1 - step(e, 0.62, 0.95), was = ctx.globalAlpha
  if (soft < 1) { ctx.globalAlpha = was * Math.min(1, (1 - soft) * 1.5); draw(ctx) }
  if (soft > 0) {
    const k = f.sight.k * lerp(0.04, 0.34, Math.min(1, e / 0.95) ** 1.6), pad = 30, W = Math.ceil((w + pad * 2) * k), H = Math.ceil((h + pad * 2) * k)
    rough ??= sheet(W, H)
    const [cv, x] = rough
    if (cv.width < W || cv.height < H) { cv.width = Math.max(cv.width, W); cv.height = Math.max(cv.height, H); exact(x) }
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height); x.setTransform(k, 0, 0, k, pad * k, pad * k)
    x.save(); draw(x); x.restore()
    ctx.globalAlpha = was * Math.min(1, soft * 1.5); ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(cv as CanvasImageSource, 0, 0, W, H, -pad, -pad, W / k, H / k)
    ctx.imageSmoothingQuality = 'low'
  }
  ctx.globalAlpha = was
}

// -- pictures ---------------------------------------------------------------------------------

const auras = new WeakMap<object, Sheet>(), SMALL = 48
/** The picture's own light round it: a tiny copy, smeared both ways, stretched when it is drawn. */
function aura(p: Pic): Sheet {
  let a = auras.get(p.image as object)
  if (a) return a
  const w = SMALL * Math.min(1, p.w / p.h), h = SMALL * Math.min(1, p.h / p.w), pad = SMALL / 3, W = w + pad * 2, H = h + pad * 2, smear = (from: CanvasImageSource, dx: number, dy: number) => { const [cv, x] = sheet(W, H); x.globalCompositeOperation = 'lighter'; for (let i = -10; i <= 10; i++) { x.globalAlpha = Math.exp(-(i * i) / 32) / 9.6; x.drawImage(from, i * dx, i * dy) } return cv }
  const [cv, x] = sheet(W, H)
  x.imageSmoothingQuality = 'high'; x.drawImage(p.image, pad, pad, w, h)
  // A dark picture gives none, so there is always a little to begin with.
  x.globalCompositeOperation = 'lighter'; x.fillStyle = see(ICE, 0.3); x.fillRect(pad, pad, w, h)
  a = smear(smear(cv as CanvasImageSource, 1, 0) as CanvasImageSource, 0, 1)
  auras.set(p.image as object, a)
  return a
}
export const image: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), src = v<string | null>('src'), p = src ? f.atlas.picture(src) : null, spot = v<Spot | null>('at'), at = spot ? find(f, spot) : null
  if (!p || (spot && !at)) return null
  const w = v<number>('size'), h = (w * p.h) / p.w, glow = v<number>('glow'), r = (v<number>('round') * Math.min(w, h)) / 2
  // Pinned, its place in the frame says how far it stands from its world.
  const { s, box } = at ? place(ctx, l, f, at.x + (v<number>('x') / 100 - 0.5) * f.sight.W, at.y + (v<number>('y') / 100 - 0.5) * f.sight.H) : place(ctx, l, f)
  if (at) ctx.globalAlpha *= outside(f.sight)
  const draw = (x: Ctx, a = 1) => {
    const was = x.globalAlpha
    x.imageSmoothingQuality = 'high'
    if (glow > 0) { const u = aura(p), k = Math.max(w, h) / SMALL, pad = (SMALL / 3) * k; x.globalAlpha = was * a * glow; x.drawImage(u as CanvasImageSource, -pad, -pad, u.width * k, u.height * k) }
    x.globalAlpha = was * a
    x.save()
    if (r > 0.5) { const o = new Path2D(); o.roundRect(0, 0, w, h, r); x.clip(o) }
    x.drawImage(p.image, 0, 0, w, h); x.restore(); x.globalAlpha = was
  }
  if (g.k !== 'draw') carry(ctx, g, w, h)
  ctx.translate(-w / 2, -h / 2)
  if (g.k === 'blur' && g.q < 1) defocus(ctx, f, g, w, h, draw)
  else if (g.k === 'draw' && g.q < 1) {
    // Its edge is plotted first, and goes again once the picture is there.
    const o = poly([[r, 0], [w, 0, r], [w, h, r], [0, h, r], [0, 0, r]], r)
    draw(ctx, step(g.q, 0.45, 1)); ctx.globalAlpha *= 1 - step(g.q, 0.75, 1); ctx.strokeStyle = ICE; ctx.lineWidth = 2 / s; plot(ctx, o, step(part(g, 0, 0.65).q, 0, 1))
  } else draw(ctx)
  return box(w, h)
}

// -- shapes --------------------------------------------------------------------------------------

function outline(look: string, w: number, h: number): Line {
  const x = w / 2, y = h / 2
  if (look === 'line') return poly([[-x, 0], [x, 0]], 0, false)
  if (look === 'ring') { const path = new Path2D(), d = ((x - y) / (x + y || 1)) ** 2; path.ellipse(0, 0, Math.max(0, x), Math.max(0, y), 0, -TAU / 4, (TAU * 3) / 4); path.closePath(); return { path, len: Math.PI * (x + y) * (1 + (3 * d) / (10 + Math.sqrt(4 - 3 * d))) } }
  if (look === 'arrow') { const n = Math.min(h * 0.86, w * 0.6), t = h * 0.23; return poly([[-x, -t], [x - n, -t], [x - n, -y], [x, 0], [x - n, y], [x - n, t], [-x, t]], Math.min(4, h * 0.03)) }
  if (look === 'cut') return poly(cutShape(w, h, Math.min(w, h) * 0.13).map(([a, b]) => [a - x, b - y] as Pt), 2)
  return poly([[-x, -y], [x, -y], [x, y], [-x, y]], 0)
}
/** A shade has no end one can see: it goes by a curve, not a straight line. */
const EASED = Array.from({ length: 13 }, (_, i) => { const k = i / 12; return [k, (1 - k) ** 2 * (1 + 2 * k) * 0.5 + (1 - k) ** 2 * 0.5] })

function scrim(ctx: Ctx, l: Layer, f: Frame, g: Go) {
  const v = reader(l, f.t), { W, H } = f.sight, side = v<string>('side'), flat = side === 'left' || side === 'right', plots = g.k !== 'fade' && g.k !== 'none' && g.k !== 'flicker' && g.k !== 'blur', deep = (flat ? v<number>('w') : v<number>('h')) * v<number>('scale') * (plots ? glide(g.out, g.q) : 1), color = v<string>('color')
  // It fills the frame along its edge. Its place moves it in from there.
  const dx = (v<number>('x') / 100 - 0.5) * W, dy = (v<number>('y') / 100 - 0.5) * H, x = side === 'right' ? W - deep + dx : side === 'left' ? 0 : dx, y = side === 'bottom' ? H - deep + dy : side === 'top' ? 0 : dy, w = flat ? deep + (side === 'left' ? dx : -dx) : W, h = flat ? H : deep + (side === 'top' ? dy : -dy)
  if (w <= 0 || h <= 0) return null
  const s = side === 'left' ? ctx.createLinearGradient(dx, 0, dx + deep, 0) : side === 'right' ? ctx.createLinearGradient(W + dx, 0, W + dx - deep, 0) : side === 'top' ? ctx.createLinearGradient(0, dy, 0, dy + deep) : ctx.createLinearGradient(0, H + dy, 0, H + dy - deep)
  for (const [k, a] of EASED) s.addColorStop(k, see(color, a))
  ctx.globalAlpha *= clamp(v<number>('alpha')) * clamp(v<number>('fill')) * (plots ? 1 : step(g.q, 0, 1)); ctx.fillStyle = s; ctx.fillRect(x, y, w, h)
  return { x: x + w / 2, y: y + h / 2, w, h, rot: 0 }
}
export const shape: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), look = v<string>('look')
  if (look === 'scrim') return scrim(ctx, l, f, g)
  const w = v<number>('w'), h = v<number>('h'), at = place(ctx, l, f), line = v<number>('line'), o = outline(look, w, h), draws = g.k === 'draw' && g.q < 1, pen = clamp(v<number>('draw')) * (draws ? step(part(g, 0, 0.75).q, 0, 1) : 1), was = ctx.globalAlpha, high = look === 'line' ? line : h
  if (!draws) carry(ctx, g, w, high)
  const on = ctx.globalAlpha
  if (look !== 'line') { ctx.globalAlpha = on * clamp(v<number>('fill')) * (draws ? step(g.q, 0.4, 1) : 1); ctx.fillStyle = v<string>('color'); ctx.fill(o.path) }
  if (line > 0 && pen > 0) { ctx.globalAlpha = on; ctx.strokeStyle = v<string>('lineColor'); ctx.lineWidth = line; ctx.lineJoin = look === 'rect' ? 'miter' : 'round'; plot(ctx, o, pen) }
  ctx.globalAlpha = was
  return at.box(w + (look === 'line' ? 0 : line), look === 'line' ? Math.max(line, 12) : h + line)
}

// -- the badge -----------------------------------------------------------------------------------------

/** As in ui/Wordmark.tsx: how far the picture of the badge, and the light of its lamps, reach past the badge itself. */
const PAD = 8, GLOW = 158
const inks = keep<Line>(20)
/** A drawn outline with the length of its longest stretch, for plotting it. */
const ink = (d: string) => inks(d.slice(0, 60), () => {
  let len = 0, best = 0, x = 0, y = 0
  for (const [, c, args] of d.matchAll(/([MLC])([^MLCZ]*)/g)) {
    const n = args.trim().split(/[ ,]+/).map(Number)
    if (c === 'M') { best = Math.max(best, len); len = 0 }
    // A curve is nearly as long as the mean of its chord and its handles.
    else if (c === 'C') len += (Math.hypot(n[4] - x, n[5] - y) + Math.hypot(n[0] - x, n[1] - y) + Math.hypot(n[2] - n[0], n[3] - n[1]) + Math.hypot(n[4] - n[2], n[5] - n[3])) / 2
    else len += Math.hypot(n[0] - x, n[1] - y)
    x = n[n.length - 2]; y = n[n.length - 1]
  }
  return { path: new Path2D(d), len: Math.max(best, len) }
})
export const logo: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), w = v<number>('size'), k = w / LOGO_W, h = LOGO_H * k, at = place(ctx, l, f), face = f.atlas.picture('logo.webp'), light = f.atlas.picture('logo-glow.webp'), glow = v<number>('glow')
  const draw = (x: Ctx, a = 1, shine = 1) => {
    const was = x.globalAlpha
    x.save(); x.scale(k, k); x.imageSmoothingQuality = 'high'
    if (light) { x.globalAlpha = was * a * shine * Math.min(1, glow * 1.4); x.drawImage(light.image, -GLOW, -GLOW, LOGO_W + GLOW * 2, LOGO_H + GLOW * 2) }
    if (face) { x.globalAlpha = was * a; x.drawImage(face.image, -PAD, -PAD, LOGO_W + PAD * 2, LOGO_H + PAD * 2) }
    if (light && glow > 0.5) { x.globalAlpha = was * a * shine * (glow - 0.5); x.globalCompositeOperation = 'lighter'; x.drawImage(light.image, -GLOW, -GLOW, LOGO_W + GLOW * 2, LOGO_H + GLOW * 2) }
    x.restore(); x.globalAlpha = was
  }
  if (g.k !== 'draw') carry(ctx, g, w, h)
  ctx.translate(-w / 2, -h / 2)
  if (g.k === 'blur' && g.q < 1) defocus(ctx, f, g, w, h, (x) => draw(x))
  else if (g.k === 'draw' && g.q < 1) {
    // Plotted like the rest of the glass, letter after letter, and a spark run round each before the metal comes up under them.
    draw(ctx, step(g.q, 0.6, 0.95), step(g.q, 0.7, 1))
    const was = ctx.globalAlpha, all = [RIM.outer, RIM.inner, ...LETTERS.map((x) => x.d)]
    ctx.save(); ctx.scale(k, k); ctx.lineJoin = 'round'
    all.forEach((d, i) => {
      const o = ink(d), q = part(g, i * 0.022, 0.55 + i * 0.022).q, u = part(g, 0.4 + i * 0.022, 0.75 + i * 0.022).q
      ctx.globalAlpha = was * (1 - step(g.q, 0.75, 1))
      spill(ctx, o, '#ffb45c', 7, 1.6, glow * 1.2, step(q, 0, 1)); ctx.strokeStyle = '#e6bf98'; ctx.lineWidth = 7; plot(ctx, o, step(q, 0, 1))
      if (u > 0 && u < 1) { ctx.globalAlpha = was; ctx.strokeStyle = '#fff6e8'; ctx.lineWidth = 11; ctx.setLineDash([o.len * 0.13, o.len * 3]); ctx.lineDashOffset = -o.len * lerp(-0.13, 1, step(u, 0, 1)); ctx.stroke(o.path); ctx.setLineDash([]); ctx.lineDashOffset = 0 }
    })
    ctx.restore(); ctx.globalAlpha = was
  } else draw(ctx)
  return at.box(w, h)
}
