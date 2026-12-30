/** What hangs on worlds: callouts, and the distance from one to another. */
import type { Layer, Spot } from '../model.ts'
import { BODY, TAU, clamp, fade, glide, lerp, loose, mix, part, reader, see, seedOf, step, type Frame, type Painter } from './kit.ts'
import { nameOf, outside } from './names.ts'
import { block, figures, write, type Block, type Face } from './text.ts'
import { figure } from './titles.ts'
import type { Box, Ctx, Sight } from './types.ts'

/** Where a spot is in the frame, and how large. */
export function find(f: Frame, at: Spot | null | undefined): { x: number; y: number; r: number; d: number; id: number | null } | null {
  if (!at) return null
  const id = 'id' in at ? at.id : null, p = id === null ? (at as { x: number; z: number }) : f.sight.place(id), s = p && f.sight.see(p.x, 0, p.z)
  return s ? { x: s.x, y: s.y, d: s.d, r: id === null ? 5 : Math.max(2, f.sight.radius(id)), id } : null
}
/** 1 in the frame, 0 once it is `far` past the edge. */
const within = (s: Sight, x: number, y: number, far: number) => 1 - step(Math.max(-x, x - s.W, -y, y - s.H), 0, far)

// -- callouts ------------------------------------------------------------------------------

type Pin = { look: string; x: number; y: number; r: number; R: number; s: number; name: Block; sub: Block | null; w: number; h: number; /** Left, top, right and bottom of its words, on either side. */ boxes: [number, number, number, number][]; side: number; elbow: [number, number]; alpha: number; id: number | null }

/** How far the waves of a pulse ring go. Its name stands clear of them. */
const reach = (R: number, size: number) => R * 0.5 + size * 0.5
const pins = new WeakMap<Frame, Map<string, Pin | null>>()
/** Where a callout goes. Worked out once a frame, before anything is drawn: names keep clear of it. */
export function pinOf(l: Layer, f: Frame): Pin | null {
  let all = pins.get(f)
  if (!all) pins.set(f, (all = new Map()))
  let p = all.get(l.id)
  if (p === undefined) all.set(l.id, (p = plan(l, f)))
  return p
}
function plan(l: Layer, f: Frame): Pin | null {
  const v = reader(l, f.t), at = find(f, v<Spot | null>('at')), { W, H } = f.sight
  if (!at) return null
  const s = v<number>('scale'), size = v<number>('size') * s, look = v<string>('look'), face: Face = { font: v('font'), weight: v('weight'), size, track: v<number>('track') * s }
  const words = String(v('text') || (at.id === null ? '' : nameOf(f, at.id))), under = String(v('sub') ?? ''), name = block(words, face, 1.06), sub = under ? block(under, { font: BODY, weight: 500, size: Math.max(11 * Math.min(1, s), size * 0.42) }, 1.28) : null
  const R = Math.max(at.r, size * (look === 'line' || look === 'tag' ? 0.15 : 0.25)) * v<number>('ring'), gap = size * 0.34, tag = look === 'tag'
  const w = Math.max(name.w, sub?.w ?? 0) + (tag ? size * 1.28 : 0), h = name.h + (sub ? size * (look === 'line' ? 0.66 : 0.34) + sub.h : 0) + (tag ? size * 0.76 : 0), boxes: Pin['boxes'] = [], edge = Math.min(W, H) * 0.025
  let side = 0, elbow: [number, number] = [0, 0]
  if (look === 'line') {
    const dx = (v<number>('dx') / 100) * W, dy = (v<number>('dy') / 100) * H, to = dx < 0 ? -1 : 1, up = name.h + size * 0.3, down = sub ? sub.h + size * 0.36 : size * 0.1
    // Near the edge of the frame the words stay in it, and the line bends to follow.
    const x = clamp(at.x + dx, to < 0 ? edge + w : edge, to < 0 ? W - edge : W - edge - w), y = clamp(at.y + dy, edge + up, H - edge - down)
    elbow = [x, y]; side = to < 0 ? 1 : 0
    boxes.push([x - (to < 0 ? w : 0), y - up, x + (to < 0 ? 0 : w), y + down]); boxes.push(boxes[0])
  } else if (look === 'ring') {
    // Underneath, or on top where there is no room.
    const off = R + reach(R, size) + gap * 0.3; boxes.push([at.x - w / 2, at.y + off, at.x + w / 2, at.y + off + h], [at.x - w / 2, at.y - off - h, at.x + w / 2, at.y - off]); side = at.y + off + h > H - edge && at.y - off - h > edge ? 1 : 0
  } else {
    const x = R + (tag ? size * 0.12 : look === 'bracket' ? gap * 1.35 : gap); boxes.push([at.x + x, at.y - h / 2, at.x + x + w, at.y + h / 2], [at.x - x - w, at.y - h / 2, at.x - x, at.y + h / 2]); side = at.x + x + w > W - edge && at.x - x - w > edge ? 1 : 0
  }
  const seen = fade(f, `pin ${l.id}`, !(v<boolean>('behind') && at.id !== null && f.sight.hidden(at.id)))
  return { look, x: at.x, y: at.y, r: at.r, R, s, name, sub, w, h, boxes, side, elbow, id: at.id, alpha: clamp(v<number>('alpha')) * seen * outside(f.sight) * within(f.sight, at.x, at.y, Math.max(90, R)) }
}

/** A dark edge under a thin bright line, so that it reads across a planet as well as across space, and a little light off it. */
function wire(ctx: Ctx, color: string, w: number, draw: () => void) {
  const was = ctx.globalAlpha
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt'
  ctx.strokeStyle = '#000000'; ctx.lineWidth = w + 2.4; ctx.globalAlpha = was * 0.42; draw()
  ctx.strokeStyle = color; ctx.lineWidth = w * 6; ctx.globalAlpha = was * 0.055; draw(); ctx.lineWidth = w * 2.8; ctx.globalAlpha = was * 0.12; draw()
  ctx.lineWidth = w; ctx.globalAlpha = was; draw()
}

export const pin: Painter = (ctx, l, f, g) => {
  const p = pinOf(l, f)
  if (!p) return null
  const b = p.boxes[p.side], box: Box = { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, w: b[2] - b[0], h: b[3] - b[1], rot: 0 }
  if (p.alpha <= 0.004) return box
  loose(ctx, box.x)
  const v = reader(l, f.t), size = p.name.face.size, color = v<string>('color'), accent = v<string>('accent'), seed = seedOf(l.id), was = ctx.globalAlpha * p.alpha, w = Math.max(1.3, size * 0.045), soft = g.k === 'fade' || g.k === 'none'
  // The mark first, then the line, then the words: whatever the move, that is the order things are pointed out in.
  const all = soft ? step(g.q, 0, 1) : 1, mark = soft ? 1 : glide(g.out, part(g, 0, 0.55).q), line = soft ? 1 : step(part(g, 0.18, 0.62).q, 0, 1), said = soft ? { ...g, k: 'none' as const } : part(g, 0.36, 1), said2 = soft ? said : part(g, 0.5, 1)
  ctx.globalAlpha = was * all
  const { x, y, R } = p
  const words = (left: number, top: number, side: -1 | 0 | 1, a: number, under = size * 0.34) => {
    if (a <= 0.004) return
    const align = side < 0 ? 'left' : side > 0 ? 'right' : 'center', at = side < 0 ? left : side > 0 ? left + p.w : left + p.w / 2, keep = ctx.globalAlpha
    ctx.globalAlpha = keep * a
    write(ctx, p.name, at, top + p.name.cap, align, { color, shadow: p.look === 'tag' ? 0 : 0.9 }, said, seed)
    if (p.sub) write(ctx, p.sub, at, top + p.name.h + under + p.sub.cap, align, { color: mix(color, accent, 0.18), shadow: p.look === 'tag' ? 0 : 0.9 }, said2, seed + 1)
    ctx.globalAlpha = keep
  }

  if (p.look === 'line') {
    const [ex, ey] = p.elbow, to = p.side ? -1 : 1, a = Math.atan2(ey - y, ex - x), x0 = x + Math.cos(a) * R, y0 = y + Math.sin(a) * R, slope = Math.max(0, Math.hypot(ex - x0, ey - y0)), len = slope + p.w, run = len * line, far = Math.hypot(ex - x, ey - y) > R
    if (far) wire(ctx, accent, w, () => {
      if (run <= 0) return
      const k = Math.min(1, run / (slope || 1)); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(lerp(x0, ex, k), lerp(y0, ey, k)); if (run > slope) ctx.lineTo(ex + to * (run - slope), ey); ctx.stroke()
    })
    // The ring closes from the point the line leaves it.
    if (mark > 0) wire(ctx, accent, w, () => { ctx.beginPath(); ctx.arc(x, y, R, a, a + TAU * Math.min(1, mark)); ctx.stroke() })
    const [bx, by] = p.boxes[0]
    words(bx, by, to < 0 ? 1 : -1, 1, size * 0.66)
    ctx.globalAlpha = was
    return box
  }

  // Which side the words are on is decided by the room there; when that changes, one fades as the other comes.
  const sides = [fade(f, `side0 ${l.id}`, p.side === 0), fade(f, `side1 ${l.id}`, p.side === 1)]
  if (p.look === 'tag') {
    ;[0, 1].forEach((i) => {
      const a = sides[i], [bx, by, bx1, by1] = p.boxes[i], h = by1 - by, n = Math.min(h * 0.44, size * 0.62), to = i ? -1 : 1, tip = i ? bx1 : bx, far = i ? bx : bx1
      if (a <= 0.004) return
      const k = soft ? 1 : glide(g.out, part(g, 0, 0.6).q), keep = ctx.globalAlpha, end = lerp(tip + to * n, far, k), sign = () => { ctx.beginPath(); ctx.moveTo(tip, y); ctx.lineTo(tip + to * n, by); ctx.lineTo(end, by); ctx.lineTo(end, by1); ctx.lineTo(tip + to * n, by1); ctx.closePath() }
      if (k <= 0) return
      ctx.globalAlpha = keep * a * 0.9; ctx.fillStyle = mix('#05090d', accent, 0.035); sign(); ctx.fill()
      ctx.globalAlpha = keep * a * 0.55; ctx.strokeStyle = accent; ctx.lineWidth = w * 0.8; ctx.lineJoin = 'miter'; ctx.stroke()
      // The point of the sign is lit: it says which world is meant.
      ctx.globalAlpha = keep * a; ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(tip, y); ctx.lineTo(tip + to * n, by); ctx.lineTo(tip + to * (n + w * 2.4), by); ctx.lineTo(tip + to * w * 2.8, y); ctx.lineTo(tip + to * (n + w * 2.4), by1); ctx.lineTo(tip + to * n, by1); ctx.closePath(); ctx.fill()
      ctx.save(); sign(); ctx.clip(); ctx.globalAlpha = keep
      words(i ? bx - size * 0.86 : bx + size * 0.86, by + size * 0.38, i ? 1 : -1, a)
      ctx.restore(); ctx.globalAlpha = keep
    })
    ctx.globalAlpha = was
    return box
  }
  if (p.look === 'bracket') {
    const e = soft ? 1 : mark, q = lerp(2.5, 1, e), S = R * q, arm = Math.min(S * 0.42, size * 0.8), keep = ctx.globalAlpha
    ctx.globalAlpha = keep * (soft ? 1 : step(g.q, 0, 0.2))
    ctx.save(); ctx.translate(x, y); ctx.rotate((1 - e) * -0.5)
    wire(ctx, accent, w * 1.5, () => { ctx.beginPath(); for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(i * S, j * (S - arm)); ctx.lineTo(i * S, j * S); ctx.lineTo(i * (S - arm), j * S) } ctx.stroke() })
    // Caught: four short marks on the cross of the target.
    ctx.globalAlpha *= step(e, 0.96, 1)
    wire(ctx, accent, w, () => { ctx.beginPath(); for (const [i, j] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { ctx.moveTo(i * (S + w), j * (S + w)); ctx.lineTo(i * (S - arm * 0.3), j * (S - arm * 0.3)) } ctx.stroke() })
    ctx.restore(); ctx.globalAlpha = keep
  }
  if (p.look === 'ring') {
    const keep = ctx.globalAlpha
    for (let i = 0; i < 3; i++) { const k = ((g.t / 2.4 + i / 3) % 1 + 1) % 1; ctx.globalAlpha = keep * (1 - k) ** 1.6 * 0.75 * mark; ctx.strokeStyle = accent; ctx.lineWidth = w * (1.3 - k * 0.8); ctx.beginPath(); ctx.arc(x, y, R + reach(R, size) * (1 - (1 - k) ** 2), 0, TAU); ctx.stroke() }
    ctx.globalAlpha = keep
    if (mark > 0) wire(ctx, accent, w * 1.25, () => { ctx.beginPath(); ctx.arc(x, y, R * lerp(0.4, 1, mark), 0, TAU); ctx.stroke() })
  }
  if (p.look === 'dot') {
    const r = Math.max(3, size * 0.13) * lerp(0, 1, mark)
    ctx.fillStyle = see('#000000', 0.45); ctx.beginPath(); ctx.arc(x, y, r * 1.55, 0, TAU); ctx.fill()
    ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill()
  }
  p.boxes.forEach(([bx, by], i) => words(bx, by, p.look === 'ring' ? 0 : i ? 1 : -1, sides[i]))
  ctx.globalAlpha = was
  return box
}

// -- how far it is ----------------------------------------------------------------------------

const PARTS = 72
/** One square of the grid is 10 scene units and 5,000 light years. */
const LY = 500
type Span = { far: number; pts: ({ x: number; y: number } | null)[]; run: number[]; len: number; from: number; to: number; pa: Spotted; pb: Spotted; gapA: number; gapB: number; face: Face; W: number; sub: Block | null; sgap: number; tw: number; roomy: number; tx: number; ty: number; clear: [number, number, number, number][]; /** What it says, that share of the way along. */ say: (k: number) => string }
type Spotted = ReturnType<typeof find>
/** The point `d` along it, and the way across the line there. */
function along({ pts, run }: Span | { pts: Span['pts']; run: number[] }, d: number) { let i = 1; while (i < PARTS && run[i] < d) i++; const p = pts[i - 1], q = pts[i]; if (!p || !q) return null; const k = clamp((d - run[i - 1]) / (run[i] - run[i - 1] || 1)), h = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { x: lerp(p.x, q.x, k), y: lerp(p.y, q.y, k), nx: -(q.y - p.y) / h, ny: (q.x - p.x) / h } }

const spans = new WeakMap<Frame, Map<string, Span | null>>()
/** Where a distance runs and where its number stands. Worked out once a frame, before anything is drawn: names keep clear of it. */
export function spanOf(l: Layer, f: Frame): Span | null {
  let all = spans.get(f)
  if (!all) spans.set(f, (all = new Map()))
  let p = all.get(l.id)
  if (p === undefined) all.set(l.id, (p = span(l, f)))
  return p
}
function span(l: Layer, f: Frame): Span | null {
  const v = reader(l, f.t), A = v<Spot | null>('a'), B = v<Spot | null>('b'), s = f.sight, spot = (q: Spot) => ('id' in q ? s.place(q.id) : q), a = A && spot(A), b = B && spot(B)
  if (!a || !b) return null
  const dx = b.x - a.x, dz = b.z - a.z, far = Math.hypot(dx, dz), bow = v<number>('bow') * 0.5
  // It lies on the disc like everything else on the map, so its marks grow smaller with distance.
  const pts = Array.from({ length: PARTS + 1 }, (_, i) => { const t = i / PARTS, c = 2 * t * (1 - t) * bow; return s.see(a.x + dx * t + dz * c, 0, a.z + dz * t - dx * c) }), run = [0]
  for (let i = 1; i <= PARTS; i++) { const p = pts[i - 1], q = pts[i]; run.push(run[i - 1] + (p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0)) }
  const len = run[PARTS], size = v<number>('size'), pa = find(f, A), pb = find(f, B), gapA = pa ? pa.r * 1.2 + size * 0.2 : 0, gapB = pb ? pb.r * 1.2 + size * 0.2 : 0, unit = v<string>('unit')
  if (far < 0.01 || len < 8) return null
  const from = Math.min(gapA, len * 0.3), to = len - Math.min(gapB, len * 0.3), face: Face = { font: v('font'), weight: v('weight'), size, track: v('track') }, say = (k: number) => (unit === 'ly' ? figure(Math.round((far * LY * k) / 100) * 100) : figure((far / 10) * k, 1))
  // Room for the whole number from the start, or the line would open wider as it counts.
  const whole = unit === 'none' ? null : figures(say(1), face), W = whole?.w ?? 0, sub = whole && block(unit === 'ly' ? 'light years' : 'squares', { font: BODY, weight: 500, size: Math.max(12, size * 0.5) }), mid = along({ pts, run }, (from + to) / 2), sgap = size * 0.24, tw = W + (sub ? sgap + sub.w : 0), roomy = whole ? step((to - from) / tw, 1.5, 2.1) : 0, clear: Span['clear'] = []
  let tx = mid?.x ?? 0, ty = mid?.y ?? 0
  // On a line too short to be broken for it, the number stands beside.
  if (whole && mid) { const up = mid.ny > 0 ? -1 : 1, off = (1 - roomy) * (whole.cap * 0.5 + size * 0.5 + Math.abs(mid.nx) * tw * 0.5); tx += mid.nx * up * off; ty += mid.ny * up * off; clear.push([tx - tw / 2 - 12, ty - size * 0.6, tx + tw / 2 + 12, ty + size * 0.6]) }
  for (let i = 0; i <= PARTS; i += 3) { const p = pts[i]; if (p) clear.push([p.x - 11, p.y - 11, p.x + 11, p.y + 11]) }
  return { far, pts, run, len, from, to, pa, pb, gapA, gapB, face, W, sub, sgap, tw, roomy, tx, ty, clear, say }
}

export const measure: Painter = (ctx, l, f, g) => {
  const p = spanOf(l, f), v = reader(l, f.t), s = f.sight, all = clamp(v<number>('alpha')) * outside(s) * ctx.globalAlpha
  if (!p || all <= 0.004) return null
  const { far, pts, run, len, from, to, pa, pb, gapA, gapB, face, W, sub, sgap, tw, roomy, tx, ty } = p, { size } = face, w = Math.max(1.4, size * 0.05), accent = v<string>('accent'), color = v<string>('color'), plots = g.k !== 'none' && g.k !== 'fade' && g.k !== 'flicker' && g.k !== 'blur'
  const on = clamp(v<number>('draw')) * (plots ? step(g.q, 0, 1) : 1), soft = plots ? 1 : step(g.q, 0, 1), end = lerp(from, to, on), num = sub && figures(p.say(on), face)
  ctx.save()
  if (num && roomy > 0) { const hw = (tw / 2 + size * 0.42) * roomy, hh = (num.cap * 0.5 + size * 0.36) * roomy; ctx.beginPath(); ctx.rect(-50, -50, s.W + 100, s.H + 100); ctx.rect(tx - hw, ty - hh, hw * 2, hh * 2); ctx.clip('evenodd') }
  ctx.globalAlpha = all * soft
  if (on > 0) {
    wire(ctx, accent, w, () => {
      ctx.beginPath()
      for (let i = 0; i <= PARTS + 1; i++) { const q = i === 0 ? along(p, from) : i > PARTS ? along(p, end) : run[i] > from && run[i] < end ? pts[i] : null; if (q) ctx.lineTo(q.x, q.y) }
      ctx.stroke()
    })
    // A mark at every grid square, a longer one at every fifth, and fifths of a square where there is room.
    const fine = (len / far) * 10 > 90 ? 5 : 1
    ctx.beginPath()
    for (let j = 1; j < (far / 10) * fine; j++) {
      const i = ((j * 10) / fine / far) * PARTS, d = lerp(run[Math.floor(i)], run[Math.min(PARTS, Math.ceil(i))], i % 1)
      if (d < from + size * 0.2 || d > end || d > to - size * 0.2) continue
      const q = along(p, d), h = size * (j % fine ? 0.11 : j % (fine * 5) ? 0.21 : 0.34) * step(end - d, 0, 26)
      if (q) { ctx.moveTo(q.x, q.y); ctx.lineTo(q.x + q.nx * h, q.y + q.ny * h) }
    }
    ctx.strokeStyle = accent; ctx.lineWidth = w * 0.8; ctx.globalAlpha = all * soft * 0.85; ctx.stroke()
    for (const [d, k, q, r] of [[from, step(on, 0, 0.06), pa, gapA], [to, step(on, 0.94, 1), pb, gapB]] as const) {
      const c = along(p, d), h = size * 0.34 * k
      if (!c || k <= 0) continue
      ctx.globalAlpha = all * soft
      wire(ctx, accent, w * 1.5, () => { ctx.beginPath(); ctx.moveTo(c.x - c.nx * h, c.y - c.ny * h); ctx.lineTo(c.x + c.nx * h, c.y + c.ny * h); ctx.stroke() })
      ctx.globalAlpha *= k
      if (q) wire(ctx, accent, w * 0.8, () => { ctx.beginPath(); ctx.arc(q.x, q.y, r - size * 0.1, 0, TAU); ctx.stroke() })
    }
    const tip = on < 1 && along(p, end)
    if (tip) { ctx.globalAlpha = all * soft; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(tip.x, tip.y, w * 1.7, 0, TAU); ctx.fill() }
  }
  ctx.restore()
  if (num && sub && on > 0) {
    const said = plots ? part(g, 0.1, 0.8) : g, left = tx - tw / 2, seed = seedOf(l.id)
    ctx.globalAlpha = all * step(on, 0, 0.12); loose(ctx, tx)
    write(ctx, num, left + W - num.w, ty + num.cap / 2, 'left', { color, shadow: 0.9 }, said, seed)
    write(ctx, sub, left + W + sgap, ty + num.cap / 2, 'left', { color: mix(color, accent, 0.35), shadow: 0.9 }, said, seed + 1)
  }
  return num ? { x: tx, y: ty, w: tw, h: num.cap + size * 0.5, rot: 0 } : { x: tx, y: ty, w: len * 0.5, h: size, rot: 0 }
}
