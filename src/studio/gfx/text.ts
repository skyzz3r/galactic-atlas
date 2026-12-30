/**
 * Lines of text: laid out, lit, and brought on and off.
 *
 * At rest a line is one call. While it moves its letters are set one by one, on the very
 * places the whole line gives them, so that nothing shifts when the move is over.
 */
import { AURE, HERE, RED, along, aurebesh, capOf, clamp, coarse, css, exact, glide, keep, lerp, rnd, sheet, step, tube, wide, type Go, type Sheet } from './kit.ts'
import type { Ctx } from './types.ts'

export type Align = 'left' | 'center' | 'right'
export type Face = { font: string; weight: string | number; size: number; /** Letter spacing, frame units. */ track?: number; italic?: boolean }
/** `line` is how far the outline stands out from the letters; `hollow` leaves only the outline. */
export type Ink = { color: string; glow?: number; shadow?: number; line?: number; lineColor?: string; hollow?: boolean }
/** Laid out: `w` by `h` from the top of the first capital to the foot of the last line. `xs` gives letters places of their own. */
export type Block = { face: Face; lines: string[]; ws: number[]; w: number; h: number; lead: number; cap: number; n: number; xs?: number[] }

const letters = keep<string[]>(400)
const split = (s: string) => letters(s, () => [...s])
export const widthOf = (f: Face, s: string) => wide(f.font, f.weight, s) * f.size + (f.track ? f.track * (split(s).length - 1) : 0)

const wraps = keep<string[]>(300)
/** Break into lines no wider than `max`. `even`: as even as they can be without another line. */
export function wrap(text: string, f: Face, max: number, even = false): string[] {
  if (!(max > 0)) return text.split('\n')
  return wraps(`${f.font}|${f.weight}|${((f.track ?? 0) / f.size).toFixed(3)}|${(max / f.size).toFixed(2)}|${even}|${text}`, () => {
    const at = (w: number) => text.split('\n').flatMap((p) => {
      const out: string[] = []
      let line = ''
      for (const word of p.split(' ')) { const next = line ? `${line} ${word}` : word; if (line && widthOf(f, next) > w) { out.push(line); line = word } else line = next }
      return [...out, line]
    })
    const first = at(max)
    if (!even || first.length < 2) return first
    let lo = max / first.length / 1.4, hi = max
    for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2, l = at(m); if (l.length > first.length || l.some((s) => widthOf(f, s) > max)) lo = m; else hi = m }
    return at(hi)
  })
}
export function block(text: string | string[], face: Face, lead = 1.2, max = 0): Block {
  const lines = typeof text === 'string' ? wrap(text, face, max) : text, ws = lines.map((s) => widthOf(face, s)), cap = capOf(face.font, face.weight) * face.size
  return { face, lines, ws, w: Math.max(0, ...ws), h: (lines.length - 1) * lead * face.size + cap, lead: lead * face.size, cap, n: lines.reduce((n, s) => n + split(s).length, 0) }
}

// -- light and shade -----------------------------------------------------------------------

type Blur = { cv: Sheet; e: number; x: number; y: number }
const blurs = keep<Blur>(140)
const SHADE = [[0.1, 0.85, 0.035], [0.42, 0.8, 0.05]], GLOW = [[0.14, 0.8, 0], [0.62, 0.75, 0]]
/** The words out of focus, in one colour: each pass a width of blur in ems, a strength and a drop. Blurs hold no detail, so they are drawn once, small, and fit any size. */
function blurred(b: Block, align: Align, color: string, passes: number[][], tag: string): Blur {
  const { face: f, lines } = b, s = f.size, tr = (f.track ?? 0) / s, ld = b.lead / s
  return blurs(`${tag}|${color}|${f.weight}|${f.font}|${tr.toFixed(3)}|${lines.length > 1 ? ld.toFixed(3) : ''}|${align}|${lines.join('\n')}`, () => {
    const far = Math.max(...passes.map((p) => p[0])), pad = far * 1.5 + 0.12, w = b.w / s + pad * 2, h = (lines.length - 1) * ld + 1.3 + pad * 2
    const e = Math.min(72, 2600 / w, 1400 / h), [cv, x] = sheet(w * e, h * e), left = align === 'left' ? pad : align === 'right' ? w - pad : w / 2, out = w * e + 50
    x.font = css(f.font, f.weight, e); x.shadowColor = color; x.shadowOffsetX = out; x.lineJoin = 'round'
    // Only the shadow of the words lands on the sheet: the words themselves are drawn beside it.
    for (const [r, a, drop] of passes) {
      x.shadowBlur = r * e; x.shadowOffsetY = drop * e; x.globalAlpha = a
      lines.forEach((line, i) => line2(x, line, left * e - (align === 'left' ? 0 : align === 'right' ? b.ws[i] / s : b.ws[i] / s / 2) * e - out, (pad + 1 + i * ld) * e, tr * e))
    }
    return { cv, e, x: left, y: pad + 1 }
  })
}
function lay(ctx: Ctx, g: Blur, size: number, x: number, y: number, alpha: number) {
  if (alpha <= 0.004) return
  const was = ctx.globalAlpha, k = size / g.e
  ctx.globalAlpha = was * Math.min(1, alpha)
  ctx.drawImage(g.cv as CanvasImageSource, x - g.x * size, y - g.y * size, g.cv.width * k, g.cv.height * k)
  ctx.globalAlpha = was
}
const shades = keep<Blur>(420)
/** The shadow of a name on the map, `size` large with its foot at x, y. There are hundreds of names: theirs are a quarter as fine, and kept apart. */
export function shade(ctx: Ctx, t: string, font: string, weight: string | number, track: number, size: number, x: number, y: number, alpha: number) {
  lay(ctx, shades(`${weight}|${font}|${(track / size).toFixed(2)}|${t}`, () => {
    const e = 20, pad = 0.7, [cv, c] = sheet((wide(font, weight, t) + (track / size) * t.length + pad * 2) * e, (1 + pad * 2) * e), out = cv.width + 50
    c.font = css(font, weight, e); c.shadowColor = '#000000'; c.shadowOffsetX = out
    for (const [r, a, drop] of SHADE) { c.shadowBlur = r * e * 1.15; c.shadowOffsetY = drop * e; c.globalAlpha = a; for (let i = 0; i < 2; i++) line2(c, t, pad * e - out, (pad + 0.85) * e, (track / size) * e) }
    return { cv, e, x: pad, y: pad + 0.85 }
  }), size, x, y, alpha)
}
/** The shadow and the glow of a block whose first line stands on `y`. */
function halo(ctx: Ctx, b: Block, x: number, y: number, align: Align, ink: Ink, alpha: number) {
  if (alpha <= 0.004 || !(ink.shadow || ink.glow)) return
  if (b.xs) { split(b.lines[0]).forEach((c, i) => halo(ctx, { ...b, lines: [c], ws: [widthOf(b.face, c)], w: widthOf(b.face, c), xs: undefined }, x + b.xs![i], y, 'left', ink, alpha)); return }
  if (ink.shadow) lay(ctx, blurred(b, align, '#000000', SHADE, 'shade'), b.face.size, x, y, ink.shadow * alpha)
  if (ink.glow) { const g = blurred(b, align, coarse(ink.color), GLOW, 'glow'); lay(ctx, g, b.face.size, x, y, ink.glow * 1.3 * alpha); if (ink.glow > 0.77) lay(ctx, g, b.face.size, x, y, (ink.glow * 1.3 - 1) * alpha) }
}

// -- drawing it -------------------------------------------------------------------------------

/** One line in the current font and colour, letter spacing by hand where the browser has none. */
function line2(ctx: Ctx, s: string, x: number, y: number, track: number, stroke = false) {
  const put = stroke ? ctx.strokeText : ctx.fillText
  if (!track) { put.call(ctx, s, x, y); return }
  if ('letterSpacing' in ctx) { ctx.letterSpacing = `${track}px`; put.call(ctx, s, x, y); ctx.letterSpacing = '0px'; return }
  for (const c of split(s)) { put.call(ctx, c, x, y); x += (ctx as Ctx).measureText(c).width + track }
}
function mark(ctx: Ctx, s: string, x: number, y: number, track: number, ink: Ink, size: number) {
  if (ink.line || ink.hollow) {
    ctx.lineJoin = 'round'; ctx.strokeStyle = ink.lineColor ?? ink.color
    ctx.lineWidth = ink.hollow ? Math.max(ink.line ?? 0, size * 0.018) : (ink.line ?? 0) * 2
    line2(ctx, s, x, y, track, true)
    if (ink.hollow) return
  }
  ctx.fillStyle = ink.color
  line2(ctx, s, x, y, track)
}
const setFace = (ctx: Ctx, f: Face) => { ctx.font = (f.italic ? 'italic ' : '') + css(f.font, f.weight, f.size) }

/** Letters that take the places of others for a moment, for a computer without Aurebesh. */
const CIPHER = 'ACEFHJKLNPTVXYZ7'
const FOCUS = [[0.03, 1.6], [0.09, 1.4], [0.22, 1.25], [0.5, 1.1]]

/**
 * Draw a block with its first line standing on `y`, starting, centred or ending at `x`.
 * `g` is how far in it is, `seed` what its small irregularities come from.
 */
export function write(ctx: Ctx, b: Block, x: number, y: number, align: Align, ink: Ink, g: Go = HERE, seed = 1) {
  if (!b.n || (g.q <= 0 && g.k !== 'none')) return
  const { face: f, lines, lead, cap } = b, s = f.size, tr = f.track ?? 0, was = ctx.globalAlpha, lit = (a: number) => { ctx.globalAlpha = was * a }
  const left = (i: number) => (align === 'left' ? x : align === 'right' ? x - b.ws[i] : x - b.ws[i] / 2), typed = g.k === 'type' && (g.since < 1.3 || g.out)
  setFace(ctx, f)
  const whole = (a = 1) => { if (a <= 0) return; halo(ctx, b, x, y, align, ink, a); lit(a); if (b.xs) split(lines[0]).forEach((c, i) => mark(ctx, c, left(0) + b.xs![i], y, 0, ink, s)); else lines.forEach((t, i) => mark(ctx, t, left(i), y + i * lead, tr, ink, s)); lit(1) }
  if (g.k === 'none' || (g.q >= 1 && !typed)) { whole(); return }

  /** Every letter in turn: which, where, its number from the start, its width, and its number if each line were read backwards. */
  const each = (fn: (c: string, x: number, y: number, i: number, w: number, back: number) => void) => {
    let i = 0
    lines.forEach((t, row) => { const cs = split(t), at = b.xs ? null : along(f.font, f.weight, t), x0 = left(row); const first = i; cs.forEach((c, j) => { fn(c, x0 + (at ? at[j] * s + tr * j : b.xs![j]), y + row * lead, i++, at ? (at[j + 1] - at[j]) * s : widthOf(f, c), first + cs.length - 1 - j) }) })
  }
  const n = b.n, spread = Math.min(0.5, (n - 1) * 0.02)
  /** How far letter `i` of all is by itself. */
  const own = (i: number, wideness = spread) => clamp((g.q - (wideness * i) / Math.max(1, n - 1)) / (1 - wideness))

  switch (g.k) {
    case 'fade': whole(step(g.q, 0, 1)); break
    case 'scale': { const e = glide(g.out, g.q), k = lerp(0.78, 1, e), cy = y - cap + b.h / 2; ctx.save(); ctx.translate(x, cy); ctx.scale(k, k); ctx.translate(-x, -cy); whole(step(g.q, 0, g.out ? 1 : 0.6)); ctx.restore(); break }
    case 'rise': case 'drop': case 'left': case 'right': {
      halo(ctx, b, x, y, align, ink, step(g.q, 0.25, 1))
      const across = g.k === 'left' || g.k === 'right', back = g.k === 'left', from = (g.k === 'rise' ? 0.75 : g.k === 'drop' ? -0.75 : back ? -1.7 : 1.7) * s
      each((c, cx, cy, i, _, last) => {
        if (c === ' ') return
        const q = own(back ? last : i), d = from * (1 - glide(g.out, q))
        if (q <= 0) return
        lit(step(q, 0, g.out ? 1 : 0.55)); mark(ctx, c, across ? cx + d : cx, across ? cy : cy + d, 0, ink, s)
      })
      break
    }
    case 'wipe': {
      const m = lines.length
      lines.forEach((t, i) => {
        const q = clamp((g.q - (0.3 * i) / m) / (1 - (0.3 * (m - 1)) / m)), e = g.out ? 1 - (1 - q) ** 1.8 : 1 - (1 - q) ** 3, w = b.ws[i], x0 = left(i), y0 = y + i * lead, reach = lerp(-0.06 * s, w + 0.06 * s, e)
        if (q <= 0) return
        ctx.save(); ctx.beginPath(); ctx.rect(x0 - s * 2, y0 - s * 3, s * 2 + reach, s * 5); ctx.clip()
        halo(ctx, m > 1 ? { ...b, lines: [t], ws: [w], w, n: 1 } : b, m > 1 ? x0 : x, y0, m > 1 ? 'left' : align, ink, 1)
        if (b.xs) split(t).forEach((c, j) => mark(ctx, c, x0 + b.xs![j], y0, 0, ink, s)); else mark(ctx, t, x0, y0, tr, ink, s)
        ctx.restore()
        // The edge that uncovers it burns, and goes out as it arrives.
        if (q < 1) { lit(step(q, 0, 0.1) * (1 - step(q, 0.55, 1))); ctx.fillStyle = ink.color; ctx.fillRect(x0 + reach, y0 - cap * 1.16, Math.max(1.5, s * 0.024), cap * 1.32); lit(1) }
      })
      break
    }
    case 'blur': {
      // From one ready-made blur to the next sharper, the letters themselves last.
      const e = 1 - (1 - g.q) ** 2, u = (1 - e) * FOCUS.length, i = Math.floor(u), r = u - i, k = 1 + 0.05 * (1 - e) ** 1.4, cy = y - cap + b.h / 2, on = step(g.q, 0, 0.35)
      ctx.save(); ctx.translate(x, cy); ctx.scale(k, k); ctx.translate(-x, -cy)
      const at = (j: number, a: number) => {
        if (a <= 0 || j > FOCUS.length) return
        if (!j) { whole(a * on); return }
        const [w, p] = FOCUS[j - 1]
        if (b.xs) split(lines[0]).forEach((c, m) => lay(ctx, blurred({ ...b, lines: [c], ws: [0], w: widthOf(f, c), xs: undefined }, 'left', coarse(ink.color), [[w, 1, 0]], `f${j}`), s, left(0) + b.xs![m], y, a * on * p))
        else lay(ctx, blurred(b, align, coarse(ink.color), [[w, 1, 0], [w, 0.6, 0]], `f${j}`), s, x, y, a * on * p)
      }
      at(i + 1, Math.min(1, r * 1.6)); at(i, Math.min(1, (1 - r) * 1.6))
      ctx.restore()
      break
    }
    case 'type': {
      const upTo = g.q >= 1 ? n : Math.floor(g.q * (n + 0.999)), clip = new Path2D()
      let cx = left(0), cy = y, i = 0
      lines.forEach((t, row) => { const m = split(t).length, at = clamp(upTo - i, 0, m); if (upTo > i || (row === 0 && !upTo)) { cy = y + row * lead; cx = left(row) + (b.xs ? b.xs[at] ?? b.ws[0] : along(f.font, f.weight, t)[at] * s + tr * at); clip.rect(left(row) - s, cy - cap - lead * 0.6, cx - left(row) + s, lead * 1.5) } i += m })
      if (upTo >= n) halo(ctx, b, x, y, align, ink, 1)
      else if (upTo) { ctx.save(); ctx.clip(clip); halo(ctx, b, x, y, align, ink, 1); ctx.restore() }
      each((c, px, py, j) => { if (j < upTo && c !== ' ') mark(ctx, c, px, py, 0, ink, s) })
      // The cursor waits a moment after the last letter, blinking, as if there might be more.
      if (g.q < 1 || Math.floor(g.since / 0.26) % 2 === 1) { ctx.fillStyle = ink.color; ctx.fillRect(cx + s * 0.07, cy - cap, s * 0.4, cap) }
      break
    }
    case 'decode': {
      halo(ctx, b, x, y, align, ink, step(g.q, 0.35, 1))
      const real = aurebesh()
      each((c, px, py, i, w) => {
        if (c === ' ') return
        const at = (0.6 * i) / Math.max(1, n - 1) + rnd(seed, i) * 0.12, q = g.q - at
        if (q <= 0) return
        if (q >= 0.28) { mark(ctx, c, px, py, 0, ink, s); return }
        if (q < 0.17 && /[a-z0-9]/i.test(c)) {
          const small = real ? 0.6 : 0.8, u = q / 0.17
          lit(u > 0.3 && u < 0.45 ? 0.25 : 1); ctx.fillStyle = RED; ctx.font = css(real ? AURE : f.font, real ? 400 : f.weight, s * small); ctx.textAlign = 'center'
          ctx.fillText(real ? c.toUpperCase() : CIPHER[Math.floor(rnd(seed + Math.floor(g.t * 18), i) * CIPHER.length)], px + w / 2, py - cap * (1 - small) * 0.5)
          ctx.textAlign = 'left'; setFace(ctx, f); lit(1)
        }
        if (q > 0.12) { const u = (q - 0.12) / 0.16; lit(step(u, 0, 0.25)); mark(ctx, c, px, py, 0, ink, s); lit((1 - u) * step(u, 0, 0.25)); ctx.fillStyle = '#ffffff'; ctx.fillText(c, px, py); lit(1) }
      })
      break
    }
    case 'draw': {
      halo(ctx, b, x, y, align, ink, step(g.q, 0.6, 1))
      each((c, px, py, i) => {
        if (c === ' ') return
        const q = own(i, spread * 0.7), pen = step(q, 0, 0.78), fill = step(q, 0.55, 1), line = 1 - step(q, 0.8, 1)
        if (q <= 0) return
        if (fill > 0) { lit(fill); mark(ctx, c, px, py, 0, ink, s) }
        if (line > 0) { lit(line); ctx.strokeStyle = ink.hollow ? ink.lineColor ?? ink.color : ink.color; ctx.lineWidth = Math.max(1.4, s * 0.018); ctx.lineJoin = 'round'; ctx.setLineDash([s * 4.6 * pen, s * 20]); ctx.strokeText(c, px, py); ctx.setLineDash([]) }
        lit(1)
      })
      break
    }
    case 'flicker': {
      halo(ctx, b, x, y, align, ink, tube(g.q))
      each((c, px, py, i) => { if (c === ' ') return; lit(tube(clamp(g.q * 1.25 - rnd(seed, i) * 0.25))); mark(ctx, c, px, py, 0, ink, s) })
      break
    }
  }
  ctx.globalAlpha = was
  exact(ctx)
}
/** The width of digits set in cells as wide as the widest, so that a count does not jitter. Everything else keeps its own. */
export function figures(s: string, face: Face): Block {
  let cell = 0
  for (let d = 0; d < 10; d++) cell = Math.max(cell, wide(face.font, face.weight, String(d)) * face.size)
  const xs: number[] = [], cs = split(s)
  let x = 0
  for (const c of cs) { const w = wide(face.font, face.weight, c) * face.size, own = c >= '0' && c <= '9' ? cell : w; xs.push(x + (own - w) / 2); x += own + (face.track ?? 0) }
  x -= face.track ?? 0
  const cap = capOf(face.font, face.weight) * face.size
  return { face, lines: [s], ws: [x], w: x, h: cap, lead: face.size * 1.2, cap, n: cs.length, xs }
}
/** Room the letters take above the capitals' tops and below the last line, for the box round them. */
export const boxOf = (b: Block) => ({ w: b.w, h: b.h + b.face.size * 0.5 })
/** The first line's foot, for a block whose middle is at `y`. */
export const footOf = (b: Block, y = 0) => y - b.h / 2 + b.cap
