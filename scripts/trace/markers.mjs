/**
 * Find every symbol the plate prints: world rings (two sizes), the square and
 * diamond marks used for nebulae and stations, and the numbered route badges.
 *
 * A symbol here is a white outline of known size around a flat fill, so that is
 * the test: sample the outline, sample the inside, and score how white the one
 * is and how flat the other is. Writes trace/markers.json.
 *
 * Run: node scripts/trace/markers.mjs
 */
import sharp from 'sharp'
import { writeFileSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const grid = JSON.parse(readFileSync(join(ROOT, 'trace', 'plate-grid.json'), 'utf8'))
const { data, info } = await sharp(join(ROOT, grid.source)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
const W = info.width, H = info.height

// Whiteness: the minimum channel, so a pale blue or salmon fill is not white.
const w = new Uint8Array(W * H)
for (let i = 0, p = 0; i < w.length; i++, p += 3) w[i] = Math.min(data[p], data[p + 1], data[p + 2])

const circle = (r, n) => Array.from({ length: n }, (_, k) => {
  const a = (k / n) * Math.PI * 2
  return [r * Math.cos(a), r * Math.sin(a)]
})
const square = (r, n) => Array.from({ length: n }, (_, k) => {
  const t = (k / n) * 4, s = Math.floor(t), f = (t - s) * 2 - 1
  return [[f * r, -r], [r, f * r], [-f * r, r], [-r, -f * r]][s]
})
const diamond = (r, n) => square(r / Math.SQRT2, n).map(([x, y]) => [(x - y) / Math.SQRT2, (x + y) / Math.SQRT2])

const SHAPES = []
for (const r of [6.5, 7.25, 8, 9, 10, 11, 12.5, 14]) SHAPES.push({ kind: 'ring', r, pts: circle(r, 28) })
for (const r of [5, 6, 7, 8]) SHAPES.push({ kind: 'square', r, pts: square(r, 28) })
for (const r of [8, 9.5, 11]) SHAPES.push({ kind: 'diamond', r, pts: diamond(r, 28) })

const hits = []
for (const s of SHAPES) {
  const off = s.pts.map(([x, y]) => Math.round(y) * W + Math.round(x))
  const inR = s.kind === 'ring' ? s.r - 3.2 : s.kind === 'square' ? s.r - 2.8 : (s.r - 3.4) * 0.72
  const inner = [[0, 0], ...circle(Math.max(1.5, inR), 12), ...circle(Math.max(1, inR * 0.5), 6)]
    .map(([x, y]) => Math.round(y) * W + Math.round(x))
  const m = Math.ceil(s.r) + 3
  for (let y = m; y < H - m; y++) {
    for (let x = m; x < W - m; x++) {
      const i = y * W + x
      // Cheap reject: the centre is never white, and most of the outline is.
      if (w[i] > 205) continue
      if (w[i + off[0]] < 130 && w[i + off[7]] < 130 && w[i + off[14]] < 130) continue
      let on = 0, sum = 0
      for (const o of off) { const v = w[i + o]; sum += v; if (v > 172) on++ }
      if (on < 18) continue
      let isum = 0, imax = 0
      for (const o of inner) { const v = w[i + o]; isum += v; if (v > imax) imax = v }
      const im = isum / inner.length
      const om = sum / off.length
      if (om - im < 38) continue
      let dev = 0
      for (const o of inner) dev += Math.abs(w[i + o] - im)
      dev /= inner.length
      hits.push({ x, y, r: s.r, kind: s.kind, on: on / 28, score: om - im - dev * 2.2 + on * 5, im, dev })
    }
  }
}
hits.sort((a, b) => b.score - a.score)
const keep = []
for (const h of hits) {
  if (keep.some((k) => Math.hypot(k.x - h.x, k.y - h.y) < Math.min(7.5, Math.max(k.r, h.r) * 0.75))) continue
  keep.push(h)
}

const out = []
for (const h of keep) {
  // Sub-pixel centre: average the qualifying hits around the winner.
  const near = hits.filter((q) => q.r === h.r && q.kind === h.kind && Math.hypot(q.x - h.x, q.y - h.y) <= 2)
  let sx = 0, sy = 0, sw = 0
  for (const q of near) { const k = Math.exp((q.score - h.score) / 12); sx += q.x * k; sy += q.y * k; sw += k }
  const px = sx / sw, py = sy / sw
  let R = 0, G = 0, B = 0, n = 0, dark = 0
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    if (dx * dx + dy * dy > 18) continue
    const p = ((Math.round(py) + dy) * W + Math.round(px) + dx) * 3
    R += data[p]; G += data[p + 1]; B += data[p + 2]; n++
    if (Math.min(data[p], data[p + 1], data[p + 2]) > 200) dark++
  }
  out.push({ px: +px.toFixed(2), py: +py.toFixed(2), r: h.r, kind: h.kind, on: +h.on.toFixed(2), dev: +h.dev.toFixed(1), score: +h.score.toFixed(0), rgb: [R / n, G / n, B / n].map(Math.round), white: +(dark / n).toFixed(2) })
}
const inGrid = out.filter((d) => d.px > grid.colFirst - 12 && d.px < grid.colFirst + 22 * grid.colCell && d.py > grid.rowFirst - 12 && d.py < grid.rowFirst + 21 * grid.rowCell)
inGrid.sort((a, b) => a.py - b.py || a.px - b.px)
writeFileSync(join(ROOT, 'trace', 'markers.json'), JSON.stringify(inGrid))
const c = {}
for (const d of inGrid) c[d.kind + ' ' + d.r] = (c[d.kind + ' ' + d.r] || 0) + 1
console.log(hits.length, 'hits →', inGrid.length, 'symbols', c)
