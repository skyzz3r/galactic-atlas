/**
 * Bake the galaxy the map floats in: starlight, nebulae and dust as seen from above.
 *
 * The renderer gives these maps thickness (see src/galaxy/deepsky.ts), so what is
 * baked here is only density and colour. Spiral arms wind the way the plate's own
 * artwork does, and the plate's paper — with its ink, captions and region tints
 * removed — modulates the result, so the bright and empty parts of the galaxy fall
 * where the printed map has them.
 *
 * Run: npm run bake  → public/img/galaxy.webp (light, gamma 2), public/img/dust.webp
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const J = (f) => JSON.parse(readFileSync(join(ROOT, f), 'utf8'))
const g = J('trace/plate-grid.json'), { borders, centre } = J('trace/borders.json'), meta = J('public/data/meta.json')
/** Half-width of the baked square, scene units, centred on the printed galactic centre. */
export const HALF = 125
const N = +(process.argv[2] ?? 2048), R0 = 106

// -- noise ---------------------------------------------------------------------
const P = new Uint16Array(512); { let s = 1977; const r = () => ((s = (s * 48271) % 2147483647) / 2147483647); const a = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]] } for (let i = 0; i < 512; i++) P[i] = a[i & 255] }
const G = [...Array(16)].map((_, i) => [Math.cos((i / 16) * 2 * Math.PI), Math.sin((i / 16) * 2 * Math.PI)])
const n2 = (x, y) => {
  const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  const d = (i, j) => { const q = G[P[P[(X + i) & 255] + ((Y + j) & 255)] & 15]; return q[0] * (fx - i) + q[1] * (fy - j) }
  const a = d(0, 0), b = d(1, 0), c = d(0, 1), e = d(1, 1)
  return (a + (b - a) * u + (c + (e - c) * u - (a + (b - a) * u)) * v) * 1.5
}
const fbm = (x, y, o = 6) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * n2(x, y); x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; a *= 0.52 } return s }
const ridge = (x, y, o = 6) => { let s = 0, a = 0.5, p = 1; for (let i = 0; i < o; i++) { const r = 1 - Math.abs(n2(x, y)); const v = r * r * p; s += a * v; p = v; x = x * 2.07 + 5.3; y = y * 2.07 + 3.1; a *= 0.5 } return s }
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// -- the plate's own paper, as a density map ------------------------------------
const pw = 1000, ph = Math.round((pw * g.H) / g.W)
const raw = await sharp(join(ROOT, g.source)).resize(pw, ph, { fit: 'fill' }).removeAlpha().raw().toBuffer()
const lum = new Float32Array(pw * ph), ok = new Float32Array(pw * ph)
for (let i = 0; i < pw * ph; i++) { const r = raw[i * 3], gg = raw[i * 3 + 1], b = raw[i * 3 + 2], x = (i % pw) / pw, y = Math.floor(i / pw) / ph; lum[i] = (r + gg + b) / 3; const ink = Math.min(r, gg, b) > 165 || (r > 190 && r - b > 60), inset = (x < 0.27 && y > 0.795) || (x > 0.865 && y > 0.868) || y < 0.035 || x < 0.035; const q = (v, o, c) => Math.abs((((v - o) / c + 1000.5) % 1) - 0.5) * c, rule = Math.min(q(x * g.W, g.colFirst, g.colCell), q(y * g.H, g.rowFirst, g.rowCell)) < 9; ok[i] = ink || inset || rule ? 0 : 1 }
const blur = (src, s) => { const R = Math.ceil(s * 2.5), k = []; for (let i = -R; i <= R; i++) k.push(Math.exp((-i * i) / (2 * s * s))); const sum = k.reduce((a, b) => a + b); for (let i = 0; i < k.length; i++) k[i] /= sum; const pass = (a, dx, dy) => { const o = new Float32Array(a.length); for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { let v = 0; for (let i = -R; i <= R; i++) { const X = Math.min(pw - 1, Math.max(0, x + dx * i)), Y = Math.min(ph - 1, Math.max(0, y + dy * i)); v += a[Y * pw + X] * k[i + R] } o[y * pw + x] = v } return o }; return pass(pass(src, 1, 0), 0, 1) }
const norm = (s) => { const a = blur(lum.map((v, i) => v * ok[i]), s), b = blur(ok, s); return a.map((v, i) => (b[i] > 1e-3 ? v / b[i] : 0)) }
const fine = norm(2.2), broad = norm(26)
const outer = borders['Outer Rim'].map(([x, y]) => [(x / g.W) * pw, (y / g.H) * ph])
const inPoly = (x, y) => { let c = false; for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) { const [a, b] = outer[i], [d, e] = outer[j]; if (b > y !== e > y && x < ((d - a) * (y - b)) / (e - b) + a) c = !c } return c }
const paper = new Float32Array(pw * ph), known = new Float32Array(pw * ph)
for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { const i = y * pw + x, tinted = inPoly(x, y); known[i] = tinted ? 0 : 1; paper[i] = tinted ? 1 + 1.5 * (fine[i] / (broad[i] || 1) - 1) : 0.22 + 1.5 * sm(52, 140, fine[i]) }
const soft = blur(paper, 3), knownS = blur(known, 9)
const plateAt = (map, X, Z) => { const u = ((X - (meta.plate.offsetX - meta.plate.sizeX / 2)) / meta.plate.sizeX) * pw, v = ((Z - (meta.plate.offsetZ - meta.plate.sizeZ / 2)) / meta.plate.sizeZ) * ph; if (u < 0 || v < 0 || u >= pw - 1 || v >= ph - 1) return null; const x = u | 0, y = v | 0, a = u - x, b = v - y, i = y * pw + x; return (map[i] * (1 - a) + map[i + 1] * a) * (1 - b) + (map[i + pw] * (1 - a) + map[i + pw + 1] * a) * b }

// -- the galaxy -------------------------------------------------------------------
const [CX, CZ] = meta.centre, light = Buffer.alloc(N * N * 3), dust = Buffer.alloc(N * N)
const PITCH = 1 / Math.tan((15.5 * Math.PI) / 180)
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const dx = ((i + 0.5) / N * 2 - 1) * HALF, dz = ((j + 0.5) / N * 2 - 1) * HALF
  // Break the perfect spiral up before measuring it: a broad bend, then fine tatters.
  const bx = fbm(dx * 0.022 + 3, dz * 0.022, 3), bz = fbm(dx * 0.022, dz * 0.022 + 40, 3), tx = fbm(dx * 0.11 + 8, dz * 0.11, 5), tz = fbm(dx * 0.11, dz * 0.11 + 21, 5)
  const wx = dx + bx * 11 + tx * 4.5, wz = dz + bz * 11 + tz * 4.5
  const r = Math.hypot(wx, wz) / R0, th = Math.atan2(-wz, wx), lr = Math.log(r + 0.03) * PITCH
  const arm = (m, ph, k) => Math.pow(Math.max(0, 0.5 + 0.5 * Math.cos(m * (th - lr) + ph)), k)
  const arms = 1.15 * arm(2, 1.2, 2.2) + 0.55 * arm(4, 0.2, 3.0), lane = Math.min(1, arm(2, 2.15, 5) + 0.7 * arm(4, 1.2, 5))
  const edge = 1 - sm(0.70, 1.04, r + bx * 0.25), un = th - 0.62 * lr, ux = r * R0 * Math.cos(un), uz = r * R0 * Math.sin(un)
  // Unwound coordinates: noise that is round there is combed along the arms here.
  const cloud = sm(-0.40, 0.42, 0.62 * fbm(ux * 0.055, uz * 0.055, 7) + 0.5 * fbm(wx * 0.09, wz * 0.09, 6)), fil = 0.72 * ridge(ux * 0.05 + 9, uz * 0.05, 7) + 0.32 * ridge(wx * 0.10, wz * 0.10, 6)
  const pd = plateAt(soft, CX + dx, CZ + dz), kn = plateAt(knownS, CX + dx, CZ + dz)
  const pl = pd === null ? 0.3 : Math.min(1.7, Math.max(0.05, pd))
  // Where the plate shows bare galaxy its paper leads; under the tints it only grains.
  const lead = kn ?? 1, body = (arms * (1 - 0.35 * lead) + 0.22 * lead) * (0.20 + 1.0 * cloud * cloud) * edge * pl
  const old = Math.exp(-Math.pow(r / 0.075, 1.1)) * 3.2 + Math.exp(-Math.pow(r / 0.20, 2)) * 0.50 + Math.exp(-r * 4.2) * 0.42
  const warm = Math.exp(-r * 1.9) * (0.10 + 0.26 * cloud + 0.22 * arms) * edge * (0.4 + 0.6 * pl)
  const young = Math.pow(body, 1.25) * (0.30 + 0.75 * Math.exp(-Math.pow((r - 0.45) / 0.36, 2))) * sm(0.07, 0.26, r)
  // Star-forming knots: small, pink, only on the arms.
  const h2 = sm(0.30, 0.75, n2(dx * 0.19, dz * 0.19) * 0.8 + n2(dx * 0.43 + 7, dz * 0.43) * 0.6) * sm(0.28, 0.75, body) * sm(0.12, 0.3, r)
  const teal = sm(0.0, 0.45, fbm(dx * 0.045 + 60, dz * 0.045 + 12, 4)) * body * 0.22
  const R = old * 1.0 + warm * 1.0 + young * 0.36 + h2 * 0.75, Gc = old * 0.74 + warm * 0.76 + young * 0.56 + h2 * 0.17 + teal * 0.55, Bc = old * 0.44 + warm * 0.56 + young * 1.05 + h2 * 0.34 + teal * 0.6
  const d = Math.min(1, Math.max(0, (sm(0.36, 0.78, fil) * (0.30 + 0.95 * lane) + 0.35 * lane * (1 - cloud)) * sm(0.03, 0.13, r) * (1 - sm(0.66, 1.0, r))))
  // Unresolved stars, so the light has grain instead of airbrush.
  const grain = 0.80 + 0.6 * Math.max(0, n2(dx * 2.9, dz * 2.9) + 0.6 * n2(dx * 6.1, dz * 6.1))
  const k = j * N + i, enc = (v) => Math.min(255, Math.round(255 * Math.sqrt(Math.min(1, v * grain * 0.62))))
  light[k * 3] = enc(R); light[k * 3 + 1] = enc(Gc); light[k * 3 + 2] = enc(Bc); dust[k] = Math.round(255 * d)
}
const img = join(ROOT, 'public', 'img')
await sharp(light, { raw: { width: N, height: N, channels: 3 } }).webp({ quality: 88 }).toFile(join(img, 'galaxy.webp'))
await sharp(dust, { raw: { width: N, height: N, channels: 1 } }).webp({ quality: 80 }).toFile(join(img, 'dust.webp'))
console.log('galaxy baked', N)
