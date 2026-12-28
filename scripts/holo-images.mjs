/** The interface's light: the haze inside its screens, the torn line that runs down them, and the flare under the console. */
import sharp from 'sharp'
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) }, mix = (a, b, k) => a + (b - a) * k, smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k) }
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j); return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v) }
const cloud = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1 + 9, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 5) * 0.17
/** Light as [strength, colour position]; the colour runs from `deep` to `pale`. */
const paint = async (name, w, h, deep, pale, at) => {
  const out = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [a, k] = at(x / w, y / h, x, y), i = (y * w + x) * 4; deep.forEach((v, c) => { out[i + c] = mix(v, pale[c], Math.min(1, k)) }); out[i + 3] = 255 * Math.min(1, Math.max(0, a)) }
  await sharp(out, { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 80, alphaQuality: 88 }).toFile(`public/img/${name}.webp`)
}
// Patches of it, thicker by the bright elbow and along the foot, with the odd streak drawn out sideways.
const haze = (seed) => (u, v) => {
  const c = cloud(u * 3.1 + seed, v * 3.1 + seed * 2), patch = smooth(0.44, 0.78, c), corner = Math.exp(-((u * 1.3) ** 2 + (v * 1.5) ** 2) * 5), foot = Math.exp(-(1 - v) * 9) * (0.4 + 0.6 * noise(u * 4, seed)), streak = smooth(0.8, 1, noise(u * 1.5 + seed, v * 46)) * smooth(0.35, 0.8, noise(u * 2.2, v * 3 + seed))
  return [0.24 * patch + 0.22 * corner + 0.20 * foot + 0.10 * streak, 0.5 * patch * c + 0.35 * corner + 0.5 * streak]
}
await Promise.all([
  paint('haze-ice', 384, 384, [22, 74, 214], [120, 214, 255], haze(3)),
  paint('haze-gold', 384, 384, [150, 78, 16], [255, 214, 130], haze(11)),
  paint('tear', 1024, 14, [60, 130, 255], [240, 252, 255], (u, v, x) => { const mid = 0.5 + (noise(x / 5, 1) - 0.5) * 0.5, d = Math.abs(v - mid) * 14, on = smooth(0.32, 0.6, noise(x / 9, 7)) * (0.35 + 0.65 * noise(x / 90, 3)), ends = smooth(0, 0.08, u) * smooth(1, 0.86, u); return [ends * (on * Math.exp(-d * d * 0.8) + 0.16 * Math.exp(-d * d * 0.06)), on * Math.exp(-d * 0.5)] }),
  paint('flare', 1200, 160, [16, 84, 255], [225, 246, 255], (u, v) => { const x = (u - 0.5) * 2, y = (v - 0.62) * 2, out = smooth(1, 0.55, Math.abs(x)) * smooth(0, 0.3, v) * smooth(1, 0.8, v), line = Math.exp(-Math.abs(y) * 30) * Math.exp(-x * x * 5), core = Math.exp(-(x * x * 46 + y * y * 60)), wash = Math.exp(-(x * x * 4 + y * y * 5)); return [out * (0.7 * line + 0.65 * core + 0.24 * wash), 0.75 * line * Math.exp(-x * x * 14) + core] }),
])
