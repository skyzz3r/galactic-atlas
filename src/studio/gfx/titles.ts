/** Titles: words, and numbers that count. */
import { BODY, CREAM, DEEP_RED, RED, clamp, lerp, mix, part, place, plot, poly, reader, seedOf, step, type Frame, type Go, type Painter, type Pt } from './kit.ts'
import type { Layer } from '../model.ts'
import { block, boxOf, figures, footOf, write, type Align, type Block, type Face, type Ink } from './text.ts'
import type { Ctx } from './types.ts'

/** How far the middle of a block is from the place its text is aligned to. */
const middle = (align: Align, w: number) => (align === 'left' ? w / 2 : align === 'right' ? -w / 2 : 0)

/** The two shapes a title can sit on, as tall and wide as it needs: a cut-corner plate and the console's index tab. */
export const cutShape = (w: number, h: number, c: number): Pt[] => [[c, 0], [w, 0], [w, h - c], [w - c, h], [0, h], [0, c]]
const tabShape = (w: number, h: number): Pt[] => { const c = Math.min(h * 0.42, w * 0.3), n = h * 0.16; return [[0, 0], [w - c, 0], [w, c], [w, h], [n, h], [0, h - n]] }

function plate(ctx: Ctx, look: string, color: string, alpha: number, b: Block, align: Align, ink: string, g: Go) {
  const s = b.face.size, px = s * (look === 'line' ? 0 : look === 'tab' ? 0.46 : 0.52), py = s * (look === 'tab' ? 0.3 : 0.38), w = b.w + px * 2, h = b.h + py * 2, x = middle(align, b.w) - w / 2, y = -h / 2
  const soft = g.k === 'fade' || g.k === 'flicker' || g.k === 'blur' || g.k === 'scale' || g.k === 'none', q = part(g, 0, 0.7).q, k = soft ? 1 : g.out ? 1 - (1 - q) ** 1.8 : 1 - (1 - q) ** 4, was = ctx.globalAlpha
  if (g.q <= 0 && g.k !== 'none') return
  if (soft) ctx.globalAlpha *= step(g.q, 0, 0.8)
  const on = ctx.globalAlpha
  ctx.save()
  if (look === 'line') {
    // Heavy where reading starts, thin where it leads.
    const t = Math.max(1.5, s * 0.022), y0 = b.h / 2 + s * 0.36, W = w * k, x0 = align === 'left' ? x : align === 'right' ? x + w - W : x + (w - W) / 2, heavy = Math.min(W, s * 1.3)
    ctx.globalAlpha = on * alpha; ctx.fillStyle = color
    ctx.fillRect(x0, y0, W, t); ctx.fillRect(align === 'left' ? x0 : align === 'right' ? x0 + W - heavy : x0 + (W - heavy) / 2, y0 - t * 1.1, heavy, t * 3.2)
    ctx.restore(); ctx.globalAlpha = was
    return
  }
  ctx.translate(x, y)
  if (k < 1) { ctx.beginPath(); ctx.rect(align === 'right' ? w * (1 - k) - 4 : align === 'center' ? (w * (1 - k)) / 2 - 4 : -4, -4, w * k + 8, h + 8); ctx.clip() }
  ctx.fillStyle = color; ctx.globalAlpha = on * alpha
  if (look === 'bar') ctx.fillRect(0, 0, w, h)
  else if (look === 'tab') ctx.fill(poly(tabShape(w, h), s * 0.03).path)
  else {
    const c = Math.min(h * 0.24, s * 0.5), o = poly(cutShape(w, h, c), s * 0.04), t = Math.max(1.4, s * 0.016), heavy = poly([[0, c + s * 0.5], [0, c], [c, 0], [c + s * 0.7, 0]], 0, false)
    ctx.fill(o.path)
    ctx.globalAlpha = on; ctx.strokeStyle = ink; ctx.lineJoin = 'round'
    ctx.globalAlpha = on * 0.5; ctx.lineWidth = t; plot(ctx, o)
    ctx.globalAlpha = on * 0.95; ctx.lineWidth = t * 3; plot(ctx, heavy)
  }
  ctx.restore(); ctx.globalAlpha = was
}

const faceOf = (v: ReturnType<typeof reader>): Face => ({ font: v('font'), weight: v('weight'), size: v('size'), track: v('track') })
const blockOf = (v: ReturnType<typeof reader>, f: Frame) => { const raw = String(v('text') ?? ''); return block(v<boolean>('caps') ? raw.toUpperCase() : raw, faceOf(v), v('lead'), (v<number>('wrap') / 100) * f.sight.W) }
/** The room a title or a number takes, for names to keep clear of: its size, and how far its middle is from its place. */
export function wordsOf(l: Layer, f: Frame): { w: number; h: number; cx: number } | null {
  const v = reader(l, f.t), size = v<number>('size'), b = l.type === 'text' ? blockOf(v, f) : figures(`${v('before')}${figure(Math.max(Math.abs(v('from')), Math.abs(v('to'))), Math.round(v('places')))}${v('after')}`, faceOf(v))
  return b.n ? { w: b.w + size, h: b.h + size * (l.type === 'text' ? 0.9 : 1.6), cx: middle(v('align'), b.w) } : null
}
export const text: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), align = v<Align>('align'), size = v<number>('size'), look = v<string>('plate'), color = v<string>('color'), b = blockOf(v, f), at = place(ctx, l, f)
  if (!b.n) return null
  // An outline in the colour nobody has chosen is black, which on a hollow letter over space is nothing at all; a tab nobody has coloured is red.
  const ink: Ink = { color, glow: v('glow'), shadow: v('shadow'), line: v('line'), lineColor: v<boolean>('hollow') && l.p.lineColor === undefined ? color : v('lineColor'), hollow: v('hollow') }, plain = look === 'none'
  if (!plain) plate(ctx, look, l.p.plateColor === undefined && look !== 'bar' && look !== 'cut' ? (look === 'tab' ? DEEP_RED : RED) : v('plateColor'), l.p.plateAlpha === undefined && look !== 'bar' && look !== 'cut' ? 1 : v('plateAlpha'), b, align, color, g)
  write(ctx, b, 0, footOf(b), align, plain || look === 'line' ? ink : { ...ink, shadow: 0 }, plain || g.k === 'fade' || g.k === 'none' ? g : part(g, 0.22, 1), seedOf(l.id))
  const box = boxOf(b), more = plain ? 0 : size * 1.04
  return at.box(box.w + more, box.h + (plain ? 0 : size * 0.26), middle(align, b.w))
}

const formats: Intl.NumberFormat[] = []
/** As `figure` in ui/Wings.tsx, but it keeps its decimals, or a count would change its length at every whole number. */
export const figure = (v: number, dp = 0) => (formats[dp] ??= new Intl.NumberFormat(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp })).format(v)

export const number: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), align = v<Align>('align'), size = v<number>('size'), face = faceOf(v), from = v<number>('from'), to = v<number>('to'), len = v<number>('count'), dp = Math.round(v<number>('places')), before = v<string>('before'), after = v<string>('after'), color = v<string>('color')
  const at = (t: number) => { const k = clamp(t / len), n = from + (to - from) * (k >= 1 ? 1 : 1 - (1 - k) ** 4); return `${before}${figure(n, dp)}${after}` }
  const t = f.t - l.start, b = figures(at(t), face)
  // Another digit makes it wider at a stroke. Its place follows as an average of the last moments, so that it slides there instead.
  let w = 0
  if (align === 'center' && t < len + 0.3) for (let i = 0; i < 9; i++) w += figures(at(t - i * 0.03), face).w / 9
  else w = b.w
  const p = place(ctx, l, f), ink: Ink = { color, glow: v('glow'), shadow: v('shadow') }, seed = seedOf(l.id), right = align === 'left' ? w : align === 'right' ? 0 : w / 2
  const note = String(v('note') ?? '').trim(), small: Face = { font: BODY, weight: 500, size: Math.max(13, size * 0.2) }, nb = note ? block(note, small, 1.25) : null, gap = size * 0.26, h = b.h + (nb ? gap + nb.h : 0), foot = -h / 2 + b.cap
  write(ctx, b, right - b.w, foot, 'left', ink, nb ? part(g, 0, 0.85) : g, seed)
  if (nb) write(ctx, nb, 0, foot + gap + nb.cap, align, { color: mix(color, CREAM, 0.3), shadow: ink.shadow, glow: lerp(0, ink.glow!, 0.4) }, part(g, 0.3, 1), seed + 1)
  const W = Math.max(b.w, nb?.w ?? 0)
  return p.box(W, h + size * 0.3, middle(align, W))
}
