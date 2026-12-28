/**
 * Trace the hyperlanes: trace/read/lanes.txt says which marks each printed lane
 * runs through, this finds the exact pixels it follows between them.
 *
 * Between two marks the lane is the cheapest path over a cost map where lane ink
 * is nearly free, captions printed over a lane cost a little, and open paper,
 * grid rules and region borders cost a lot. Every world whose ring the lane
 * actually touches is then recorded as a stop, whether or not it was listed.
 *
 * Run: node scripts/trace/lanes.mjs [debug.jpg x0,y0,x1,y1 scale]  → trace/lanes.json (plate px)
 */
import sharp from 'sharp'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), T = join(ROOT, 'trace')
const J = (f) => JSON.parse(readFileSync(join(T, f), 'utf8'))
const g = J('plate-grid.json'), { worlds, badges } = J('plate-worlds.json'), { borders } = J('borders.json')
const { data, info } = await sharp(join(ROOT, g.source)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
const W = info.width, H = info.height, N = W * H
const key = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const mn = new Uint8Array(N), sat = new Uint8Array(N)
for (let i = 0, p = 0; i < N; i++, p += 3) { const a = data[p], b = data[p + 1], c = data[p + 2]; mn[i] = Math.min(a, b, c); sat[i] = Math.max(a, b, c) - mn[i] }
const cost = new Float32Array(N).fill(6)
const DIR = [[1, 0], [0, 1], [0.707, 0.707], [0.707, -0.707], [0.924, 0.383], [0.924, -0.383], [0.383, 0.924], [0.383, -0.924]]
for (let y = 12; y < H - 12; y++) for (let x = 12; x < W - 12; x++) {
  const i = y * W + x; if (mn[i] < 118 || sat[i] > 70) continue
  // How far this pixel stands above the paper on BOTH sides, in the best direction.
  let v = 0; for (const [dx, dy] of DIR) { const a = mn[Math.round(y + dy * 8) * W + Math.round(x + dx * 8)], b = mn[Math.round(y - dy * 8) * W + Math.round(x - dx * 8)]; v = Math.max(v, mn[i] - Math.max(a, b)) }
  if (v > 14) cost[i] = Math.max(0.35, 4 - (v - 14) * 0.11)
}
// Region borders and grid rules look like lanes; make them poor ones.
for (const [k, pts] of Object.entries(borders)) for (const [x, y] of pts) for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) { const i = Math.round(y + dy) * W + Math.round(x + dx); if (cost[i] < 3 && sat[i] > 22) cost[i] = 3 }
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = Math.abs(((x - g.colFirst) / g.colCell + 1000.5) % 1 - 0.5) * g.colCell, b = Math.abs(((y - g.rowFirst) / g.rowCell + 1000.5) % 1 - 0.5) * g.rowCell; if (Math.min(a, b) < 2.6) { const i = y * W + x; cost[i] = Math.max(cost[i], 1.6) } }
// Captions: pure white or orange. A lane may run under one, but never prefers to.
const cap = new Uint8Array(N)
for (let i = 0, p = 0; i < N; i++, p += 3) if (mn[i] > 230 || (data[p] > 205 && data[p] - data[p + 2] > 70 && data[p + 1] > 135)) cap[i] = 1
for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) if (cap[y * W + x]) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const i = (y + dy) * W + x + dx; cost[i] = 2.1 }
for (const m of [...worlds, ...badges.map((b) => ({ ...b, r: 14 }))]) { const R = Math.ceil(m.r + 3); for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= R * R) cost[(Math.round(m.py) + dy) * W + Math.round(m.px) + dx] = 1.3 }

const find = new Map(); for (const w of worlds) find.set(key(w.name) + (w.name === 'Eyo-Dajuritz' && w.cell === 'Q-10' ? 'q10' : ''), w)
const badge = new Map(badges.map((b) => [b.n, b]))
const at = (t) => { if (t[0] === '@') { const [x, y] = t.slice(1).split(',').map(Number); let b = [1e9, x, y]; for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) { const c = cost[(y + dy) * W + x + dx] + Math.hypot(dx, dy) * 0.06; if (c < b[0]) b = [c, x + dx, y + dy] } return { px: b[1], py: b[2] } } if (t[0] === '#') { const b = badge.get(+t.slice(1)); if (!b) throw Error('no badge ' + t); return b } const w = find.get(key(t)); if (!w) throw Error('no world ' + t); return w }

function wire(A, B) {
  const M = 46, x0 = Math.max(0, Math.round(Math.min(A.px, B.px)) - M), y0 = Math.max(0, Math.round(Math.min(A.py, B.py)) - M), w = Math.min(W, Math.round(Math.max(A.px, B.px)) + M) - x0, h = Math.min(H, Math.round(Math.max(A.py, B.py)) + M) - y0
  const D = new Float32Array(w * h).fill(1e9), P = new Int32Array(w * h).fill(-1), Q = []
  const st = (Math.round(A.py) - y0) * w + Math.round(A.px) - x0, en = (Math.round(B.py) - y0) * w + Math.round(B.px) - x0
  const put = (d, i) => (Q[(d * 3) | 0] ??= []).push(i); D[st] = 0; put(0, st)
  out: for (let b = 0; b < Q.length; b++) { const q = Q[b]; if (!q) continue; for (let t = 0; t < q.length; t++) { const i = q[t]; if (((D[i] * 3) | 0) !== b) continue; if (i === en) break out
    const x = i % w, y = (i / w) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X, d = D[i] + cost[(Y + y0) * W + X + x0] * (dx && dy ? 1.414 : 1); if (d < D[j] - 1e-5) { D[j] = d; P[j] = i; put(d, j) } } } }
  const o = []; for (let i = en; i !== -1; i = P[i]) o.push([x0 + (i % w), y0 + ((i / w) | 0)]); return o.reverse()
}
/** Centre each point across the stroke, then smooth; ends stay pinned to their marks. */
function settle(p, sigma) {
  const c = p.map((q, i) => { if (i < 3 || i > p.length - 4) return q; const a = p[Math.max(0, i - 6)], b = p[Math.min(p.length - 1, i + 6)]; let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; let s = 0, k = 0; for (let t = -5; t <= 5; t++) { const i2 = Math.round(q[1] + ny * t) * W + Math.round(q[0] + nx * t), v = Math.max(0, 1.6 - cost[i2]); s += v * t; k += v } return k > 1.2 ? [q[0] + (nx * s) / k, q[1] + (ny * s) / k] : q })
  const R = Math.ceil(sigma * 2.5); const sm = c.map((q, i) => { const r = Math.min(R, i, c.length - 1 - i); let x = 0, y = 0, w = 0; for (let d = -r; d <= r; d++) { const e = Math.exp(-(d * d) / (2 * sigma * sigma)); x += c[i + d][0] * e; y += c[i + d][1] * e; w += e } return [x / w, y / w] })
  const o = [sm[0]]; for (const q of sm) if (Math.hypot(q[0] - o.at(-1)[0], q[1] - o.at(-1)[1]) > 3.5) o.push(q); if (Math.hypot(sm.at(-1)[0] - o.at(-1)[0], sm.at(-1)[1] - o.at(-1)[1]) > 0.5) o.push(sm.at(-1)); return o
}
const lanes = [], weak = []
for (const line of readFileSync(join(T, 'read', 'lanes.txt'), 'utf8').split(/\r?\n/)) {
  if (!line || line[0] === '#') continue
  const m = /^(trunk|lane) (.+)$/.exec(line), toks = m[2].split(' > ').map((s) => s.trim())
  let path = []; const stops = []
  for (let i = 0; i < toks.length; i++) { const B = at(toks[i]); if (i) { const A = at(toks[i - 1]), s = wire(A, B); let bad = 0, n = 0; for (const q of s) { const c = cost[q[1] * W + q[0]]; n++; if (c > 2.4) bad++ } if (bad / n > 0.16 && n > 14) weak.push(`${toks[i - 1]} > ${toks[i]} ${(100 * bad / n).toFixed(0)}% off ink`); path.push(...(path.length ? s.slice(1) : s)) } }
  path = settle(path, m[1] === 'trunk' ? 7 : 4)
  const len = [0]; for (let i = 1; i < path.length; i++) len.push(len[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]))
  for (const w of worlds) { let b = 1e9, k = 0; for (let i = 0; i < path.length; i++) { const d = Math.hypot(path[i][0] - w.px, path[i][1] - w.py); if (d < b) { b = d; k = i } } if (b <= w.r + 1.5 || toks.includes(w.name) && b < 14) stops.push([len[k], w.name + (w.name === 'Eyo-Dajuritz' ? '@' + w.cell : '')]) }
  stops.sort((a, b) => a[0] - b[0])
  lanes.push({ trunk: m[1] === 'trunk', badges: toks.filter((t) => t[0] === '#').map((t) => +t.slice(1)), stops: stops.map((s) => s[1]), at: stops.map((s) => +(s[0] / len.at(-1)).toFixed(5)), path: path.map((q) => [+q[0].toFixed(1), +q[1].toFixed(1)]) })
}
const on = new Set(lanes.flatMap((l) => l.stops)), bs = new Set(lanes.flatMap((l) => l.badges))
console.log(lanes.length, 'lanes', on.size, 'worlds on a lane; badges unused:', badges.map((b) => b.n).filter((n) => !bs.has(n)).join(' ') || 'none')
console.log(weak.length, 'weak links', weak.join('\n  '))
writeFileSync(join(T, 'lanes.json'), JSON.stringify(lanes))
if (process.argv[2]) {
  const [X0, Y0, X1, Y1] = process.argv[3].split(',').map(Number), S = +(process.argv[4] || 1), w = Math.floor((X1 - X0) * S), h = Math.floor((Y1 - Y0) * S)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` + lanes.map((l, k) => `<path d="M${l.path.map((q) => ((q[0] - X0) * S).toFixed(1) + ' ' + ((q[1] - Y0) * S).toFixed(1)).join('L')}" fill="none" stroke="hsl(${(k * 67) % 360} 100% 58%)" stroke-width="${l.trunk ? 2.4 : 1.5}"/>`).join('') + '</svg>'
  await sharp(await sharp(join(ROOT, g.source)).extract({ left: X0, top: Y0, width: X1 - X0, height: Y1 - Y0 }).resize({ width: w, height: h, fit: 'fill' }).toBuffer()).composite([{ input: Buffer.from(svg), left: 0, top: 0 }]).jpeg({ quality: 92 }).toFile(process.argv[2])
}
